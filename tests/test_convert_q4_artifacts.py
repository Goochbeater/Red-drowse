from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path

import numpy as np
import pytest
import torch
from safetensors.torch import load_file, save_file

_ROOT = Path(__file__).parents[1]


def _load(name: str):
    spec = importlib.util.spec_from_file_location(name, _ROOT / "browser-runtime" / f"{name}.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


convert_q4 = _load("convert_q4_artifacts")
mlc_q4 = _load("mlc_q4_torch")
olmo_hybrid = pytest.importorskip("transformers.models.olmo_hybrid")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def tiny_source(directory: Path) -> None:
    """A Gated DeltaNet layer and an attention layer, in bf16 as such checkpoints come."""
    from transformers import OlmoHybridConfig, OlmoHybridForCausalLM

    torch.manual_seed(11)
    config = OlmoHybridConfig(
        vocab_size=128, hidden_size=64, intermediate_size=96, num_hidden_layers=2, num_attention_heads=2,
        num_key_value_heads=2, linear_num_key_heads=2, linear_num_value_heads=2, linear_key_head_dim=32,
        layer_types=["linear_attention", "full_attention"], max_position_embeddings=256,
        pad_token_id=0, eos_token_id=1, bos_token_id=None, tie_word_embeddings=False,
    )
    OlmoHybridForCausalLM(config).to(torch.bfloat16).save_pretrained(directory, safe_serialization=True)


@pytest.fixture
def parts(tmp_path: Path) -> tuple[Path, Path, dict, Path, Path]:
    source, tokenizer = tmp_path / "source", tmp_path / "tokenizer"
    tiny_source(source)
    tokenizer.mkdir()
    (tokenizer / "tokenizer.json").write_text('{"model": {}}\n')
    (tokenizer / "tokenizer_config.json").write_text('{"model_max_length": 256}\n')
    model = {
        "id": "tiny-base", "modelType": "base", "architecture": "olmo_hybrid", "weightFormat": "mlc-q4f32_1",
        "sourceRepository": "fixture/tiny", "sourceRevision": "a" * 40, "convertedRepository": "stdlogits/drowse-web-tiny",
        "convertedRevision": None, "weightsSha256": None,
        "tokenizerSha256": sha256(tokenizer / "tokenizer.json"),
        "tokenizerConfigSha256": sha256(tokenizer / "tokenizer_config.json"), "chatTemplateSha256": None,
        "hiddenSize": 64, "layerMap": [0, 1], "contextProfiles": [128], "prefillChunkSize": 128,
    }
    rng = np.random.default_rng(3)
    for name, rows in (("calibration", 24), ("held-out", 4)):
        np.savez(tmp_path / f"{name}.npz", ids=rng.integers(2, 128, (rows, 48), dtype=np.int32))
    lock = {"schemaVersion": 3, "wireFormat": "melatonin-hook-program-v1", "models": [model]}
    return source, tokenizer, lock, tmp_path / "calibration.npz", tmp_path / "held-out.npz"


def read_back(directory: Path) -> dict[str, tuple[dict, np.ndarray]]:
    out = {}
    for shard in json.loads((directory / "tensor-cache.json").read_text())["records"]:
        blob = (directory / shard["dataPath"]).read_bytes()
        assert len(blob) == shard["nbytes"]
        for record in shard["records"]:
            dtype = {"uint32": "<u4", "float16": "<f2", "float32": "<f4"}[record["dtype"]]
            raw = blob[record["byteOffset"] : record["byteOffset"] + record["nbytes"]]
            if record["format"] == "f32-to-bf16":
                value = torch.frombuffer(bytearray(raw), dtype=torch.bfloat16).float().numpy()
            else:
                value = np.frombuffer(raw, dtype)
            out[record["name"]] = record, value.reshape(record["shape"])
    return out


def test_writes_what_the_engine_reads(parts: tuple, tmp_path: Path) -> None:
    source, tokenizer, lock, calibration, held_out = parts
    output = tmp_path / "out"
    entry = convert_q4.convert(
        lock, "tiny-base", source, tokenizer, output, calibration=calibration, held_out=held_out, device="cpu"
    )
    original, stored = load_file(source / "model.safetensors"), read_back(output)
    matrices = {name for name in original if name.endswith(("_proj.weight", "embed_tokens.weight", "lm_head.weight"))}
    kept = {name for name in matrices if ".a_proj." in name or ".b_proj." in name}
    assert len(kept) == 2
    assert set(stored) == {
        f"{name.removesuffix('.weight')}.{part}" for name in matrices - kept for part in ("q_weight", "q_scale")
    } | (set(original) - (matrices - kept))
    for name in matrices - kept:
        stem = name.removesuffix(".weight")
        assert stored[f"{stem}.q_scale"][0]["dtype"] == "float16"
        weight = mlc_q4.dequantize_q4(stored[f"{stem}.q_weight"][1], stored[f"{stem}.q_scale"][1].astype(np.float32))
        source_weight = original[name].float().numpy()
        assert weight.shape == source_weight.shape
        assert np.abs(weight - source_weight).mean() < 0.25 * np.abs(source_weight).mean()
    for name in set(original) - matrices:  # vectors and convolutions, bit for bit
        assert stored[name][0]["format"] == "f32-to-bf16"
        assert np.array_equal(stored[name][1], original[name].float().numpy())
    for name in kept:
        assert np.array_equal(stored[name][1], original[name].float().numpy().astype(np.float16))

    chat = json.loads((output / "mlc-chat-config.json").read_text())
    assert (chat["model_type"], chat["quantization"], chat["eos_token_id"]) == ("olmo_hybrid", "q4f32_1", 1)
    assert chat["model_config"] == json.loads((source / "config.json").read_text())
    files = {record["path"]: record for record in entry["files"]}
    assert set(files) == {path.name for path in output.iterdir()} - {"lock-entry.json"}
    assert files["tensor-cache.json"]["role"] == "weight_manifest"
    assert files["params_shard_0.bin"]["role"] == "weight"
    assert entry["modelIdentity"]["weightFormat"] == "mlc-q4f32_1"
    assert entry["modelIdentity"]["weightsSha256"] == entry["weightsSha256"]
    assert json.loads((output / "lock-entry.json").read_text()) == entry
    check = entry["conversion"]["heldOut"]
    assert check["tokens"] == 4 * 48 and 0 < check["meanKl"] < 0.05 and check["top1Agreement"] > 0.5


def test_the_written_model_opens_again(parts: tuple, tmp_path: Path) -> None:
    """Its next-token distributions are the ones the converter measured, taken again from the files."""
    source, tokenizer, lock, calibration, held_out = parts
    output = tmp_path / "out"
    entry = convert_q4.convert(
        lock, "tiny-base", source, tokenizer, output, calibration=calibration, held_out=held_out, device="cpu"
    )
    text = convert_q4.rows_of(held_out)
    with torch.no_grad():
        truth = convert_q4.distributions(convert_q4.load_network(source, None, "cpu"), text)
        again = convert_q4.distance(mlc_q4.build_source_model(output), text, truth)
    # A divergence is a sum of float32 differences: its last digits depend on the machine and its threads.
    assert again == pytest.approx(entry["conversion"]["heldOut"], rel=1e-4, abs=1e-6)


def test_rounding_for_a_text_beats_rounding_each_weight() -> None:
    torch.manual_seed(5)
    inputs = torch.randn(4096, 64) @ torch.randn(64, 64)  # correlated, as activations are
    weights, gram = torch.randn(48, 64), inputs.T @ inputs

    def lost(rounded: torch.Tensor) -> float:
        change = weights - rounded
        return float(((change @ gram) * change).sum())

    groups = weights.unflatten(-1, (-1, 32))
    scale = groups.abs().amax(-1, keepdim=True) / 7
    nearest = (torch.round(groups / scale) * scale).flatten(-2)
    alone, together = convert_q4.restored(*convert_q4.round_alone(weights)), convert_q4.restored(*convert_q4.round_for(weights, gram))
    assert lost(together) < 0.75 * lost(alone)
    assert lost(alone) < lost(nearest)


def test_levels_survive_packing() -> None:
    levels = torch.arange(-7, 9, dtype=torch.int8).repeat(3, 4)
    scales = torch.tensor([[0.5, -0.25], [1.0, 2.0], [0.0, 3.0]])
    words = np.frombuffer(convert_q4.packed(levels), "<u4").reshape(3, 8)
    assert np.array_equal(mlc_q4.dequantize_q4(words, scales.numpy()), convert_q4.restored(levels, scales).numpy())


def test_refusals_leave_no_output(parts: tuple, tmp_path: Path) -> None:
    source, tokenizer, lock, calibration, _ = parts
    output = tmp_path / "out"
    f16_lock = {**lock, "models": [{**lock["models"][0], "weightFormat": "safetensors-f16"}]}
    with pytest.raises(convert_q4.ConversionError, match="locked as 'safetensors-f16', not mlc-q4f32_1"):
        convert_q4.convert(f16_lock, "tiny-base", source, tokenizer, output, calibration=calibration, device="cpu")
    wrong = {**lock, "models": [{**lock["models"][0], "tokenizerSha256": "0" * 64}]}
    with pytest.raises(convert_q4.ConversionError, match="tokenizer.json is"):
        convert_q4.convert(wrong, "tiny-base", source, tokenizer, output, calibration=calibration, device="cpu")
    tensors = load_file(source / "model.safetensors")
    name = next(key for key in tensors if key.endswith("norm.weight"))
    tensors[name] = torch.full_like(tensors[name], float("inf"))
    save_file(tensors, str(source / "model.safetensors"), metadata={"format": "pt"})
    with pytest.raises(convert_q4.ConversionError):
        convert_q4.convert(lock, "tiny-base", source, tokenizer, output, calibration=calibration, device="cpu")
    assert not output.exists()
