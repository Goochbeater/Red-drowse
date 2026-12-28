from __future__ import annotations

import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import pytest
import torch
from safetensors.torch import load_file, save_file

pytest.importorskip("drowse")
tokenizers = pytest.importorskip("tokenizers")

_BROWSER_RUNTIME = Path(__file__).parents[1] / "browser-runtime"
D, V, LAYERS = 8, 12, 3
WORDS = ["<|endoftext|>", " the", " of", " time", " people", " light", " water", " never", "xq", " day", " night", " music"]


@pytest.fixture
def builder(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.syspath_prepend(str(_BROWSER_RUNTIME))
    spec = importlib.util.spec_from_file_location("published_lens_packs", _BROWSER_RUNTIME / "published_lens_packs.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    monkeypatch.setitem(sys.modules, spec.name, module)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module.packs, "lens_words", lambda: ["time", "light", "nowhere", "music"])
    return module


def tiny(root: Path, corpus: dict) -> tuple[Path, Path]:
    """A converted Olmicro of three layers, and lenses published for it."""
    from tokenizers import Tokenizer, models, pre_tokenizers
    from tokenizers.pre_tokenizers import Split

    model, lenses = root / "model", root / "lenses"
    model.mkdir()
    tokenizer = Tokenizer(models.WordLevel({word: i for i, word in enumerate(WORDS)}, unk_token="xq"))
    tokenizer.pre_tokenizer = pre_tokenizers.Sequence([Split(" ", "merged_with_next")])
    tokenizer.add_special_tokens(["<|endoftext|>"])
    tokenizer.save(str(model / "tokenizer.json"))
    torch.manual_seed(5)
    save_file({
        "model.embed_tokens.weight": torch.randn(V, D).half(), "lm_head.weight": torch.randn(V, D).half(),
        "model.embed_norm.weight": (1 + torch.rand(D)).half(),
    }, str(model / "model.safetensors"))
    (model / "config.json").write_text(json.dumps({"model_type": "olmicro", "embed_scale": 2.5, "embedding_norm_eps": 1e-6}))
    (model / "lock-entry.json").write_text(json.dumps({"id": "olmicro-tiny", "modelIdentitySha256": "b" * 64, "modelIdentity": {
        "sourceModel": "allenai/Olmicro-tiny", "sourceRevision": "a" * 40, "hiddenSize": D, "layerMap": list(range(LAYERS)),
        "tokenizerSha256": hashlib.sha256((model / "tokenizer.json").read_bytes()).hexdigest(),
    }}))
    dataset = corpus["dataset"]
    for family, key in (("r", "J"), ("s", "K")):
        (lenses / f"{family}-lens").mkdir(parents=True)
        for name in (("lens", "mid") if family == "r" else ("out", "mid")):
            torch.save({key: {layer: torch.randn(D, D) for layer in range(LAYERS)}, "d_model": D, "provenance": {
                "model_id": "allenai/olmicro-tiny", "dataset_id": f"{dataset['repository']}@{dataset['revision']}", "rows": [0, 1000], "rows_sha256": "c" * 64,
                "n_prompts": 1000, "t_max": 128, "skip_first": 16, "split_half": [0.1, 0.2], "config_json": json.dumps({"rules": {"half_rule": 0.5}}),
            }}, lenses / f"{family}-lens" / f"{name}.pt")
    torch.save({"counts": torch.tensor([9, 40, 30, 20, 10, 9, 8, 7, 2, 6, 5, 4]).repeat_interleave(1)}, root / "token_counts.pt")
    return model, lenses


def test_binds_the_published_matrices_and_reads_the_converted_rows(tmp_path: Path, builder) -> None:
    corpus = json.loads(builder.CORPUS.read_text())
    model, lenses = tiny(tmp_path, corpus)
    output = tmp_path / "packs"
    command = [str(model), str(lenses), str(output), "--counts", str(tmp_path / "token_counts.pt"), "--revision", "d" * 40]
    if (corpus["attributionApproval"] or {}).get("reviewStatus") != "approved":
        with pytest.raises(builder.packs.PackBuildError, match="not approved"):
            builder.main(command)
    assert builder.main([*command, "--draft"]) == 0

    for family, kind, site, name, key, layers in (("R", "jlens", "out", "r-lens/lens", "J", 2), ("R", "jlens", "mid", "r-lens/mid", "J", 3), ("S", "slens", "out", "s-lens/out", "K", 3)):
        pack = output / kind / "packs" / kind
        manifest = json.loads((pack / "manifest.json").read_text())
        assert (manifest["kind"], manifest["format_version"], manifest["model_fingerprint"], manifest["corpus_sha256"]) == (family, 7, "b" * 64, "c" * 64)
        assert manifest["corpus_spec"] == corpus["corpusSpec"]
        assert manifest["sites"][site]["layers"] == list(range(layers))
        # A layer past the fitted ones is the identity's: nothing to differ by between two halves.
        assert manifest["sites"][site]["split_half"] == {str(layer): [0.1, 0.2, 0.0][layer] for layer in range(layers)}
        published = torch.load(lenses / f"{name}.pt", weights_only=True)[key]
        for layer in range(layers):
            path = pack / manifest["sites"][site]["tensor_files"][str(layer)]
            assert hashlib.sha256(path.read_bytes()).hexdigest() == manifest["sites"][site]["tensor_sha256"][str(layer)]
            assert torch.equal(load_file(path)[f"layer_{layer}"], published[layer])

    weights = load_file(model / "model.safetensors")
    words = json.loads((output / "jlens/packs/jlens/browser-vocabulary.json").read_text())["words"]
    assert [entry["word"] for entry in words] == ["time", "light", "music"]
    rows = load_file(output / "jlens/packs/jlens/browser-vocabulary.safetensors")["unembedding"]
    assert torch.equal(rows, weights["lm_head.weight"].float()[[entry["token_id"] for entry in words]])

    # The S read's statistics are those of what a token adds to the residual: the scaled row through the embedding's norm.
    pack = output / "slens/packs/slens"
    record = json.loads((pack / "embedding-statistics.json").read_text())
    scaled = weights["model.embed_tokens.weight"].double() * 2.5
    entering = scaled / (scaled.square().mean(-1, keepdim=True) + 1e-6).sqrt() * weights["model.embed_norm.weight"].double()
    # (Tokens seen at least five times, the special one left out.)
    kept = torch.tensor([1, 2, 3, 4, 5, 6, 7, 9, 10])
    assert record["mask"]["kept"] == len(kept) and record["embedding_scale"] == 2.5
    statistics = load_file(pack / "embedding-statistics.safetensors")
    assert torch.allclose(statistics["mean_E"].double(), entering[kept].mean(0), atol=1e-5)
    assert torch.allclose(statistics["sigma_E"].double(), torch.cov(entering[kept].T, correction=0), atol=1e-5)


def test_refuses_another_models_lens(tmp_path: Path, builder) -> None:
    model, lenses = tiny(tmp_path, json.loads(builder.CORPUS.read_text()))
    record = json.loads((model / "lock-entry.json").read_text())
    record["modelIdentity"]["sourceModel"] = "allenai/olmicro-other"
    (model / "lock-entry.json").write_text(json.dumps(record))
    with pytest.raises(builder.packs.PackBuildError, match="is a lens of allenai/olmicro-tiny"):
        builder.main([str(model), str(lenses), str(tmp_path / "packs"), "--revision", "d" * 40, "--draft"])
    assert not (tmp_path / "packs").exists()
