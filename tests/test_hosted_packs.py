"""The hosted pack builder on tiny random models: the statistics against their definitions, taken
through the model's own modules, and a whole pack set from a fitted lens."""

from __future__ import annotations

import dataclasses
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

import pytest
import torch
from rslens import RSLenses, fit_rs_lenses, load_bundle
from safetensors.torch import load_file, save_file

ROOT = Path(__file__).parents[1]
sys.path[:0] = [str(ROOT / "browser-runtime"), str(ROOT / "tests")]

import build_hosted_packs as packs
import fit_lens
from browser_model import BrowserModel, load_browser_model
from neutral_pass import neutral_pass
from relp.adapters import get_layers
from relp.spec import NormSpec
from rslens.units import EmbeddingStats
from tiny_models import HEADS, LAYERS, SPECIALS, WIDTH, write_tiny_checkpoint
from unit_statistics import Readout, layer_statistics, split_population

LENS_FAMILIES = ("gemma3_text", "qwen3")
#: Per family: the MLP's down projection, the mixer's output projection, the input of the MLP.
MODULES = {
    "gemma3_text": ("mlp.down_proj", "self_attn.o_proj", "pre_feedforward_layernorm"),
    "qwen3": ("mlp.down_proj", "self_attn.o_proj", "post_attention_layernorm"),
    "gpt2": ("mlp.c_proj", "attn.c_proj", "ln_2"),
    "gpt_neox": ("mlp.dense_4h_to_h", "attention.dense", "post_attention_layernorm"),
}


@pytest.fixture(scope="module")
def checkpoints(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Path]:
    root = tmp_path_factory.mktemp("checkpoints")
    return {family: write_tiny_checkpoint(root / family, family) for family in SPECIALS}


def neutral_rows(browser: BrowserModel, count: int = 30) -> list[dict[str, Any]]:
    """Rows of different lengths, each pooled a little before its end; one ends before any head
    scale is counted."""
    generator = torch.Generator().manual_seed(3)
    lengths = [9, *torch.randint(20, 60, (count - 1,), generator=generator).tolist()]
    return [
        {"input_ids": torch.randint(0, len(browser.tokenizer), (length,), generator=generator).tolist(), "content_end": length - 3}
        for length in lengths
    ]


# --------------------------------------------------------------------------- neutral pass

@pytest.mark.parametrize("family", SPECIALS)
def test_neutral_pass_matches_each_row_run_alone(checkpoints: dict[str, Path], family: str, monkeypatch: pytest.MonkeyPatch) -> None:
    browser = load_browser_model(checkpoints[family])
    rows = neutral_rows(browser)
    monkeypatch.setattr("neutral_pass.BATCH", 7)
    neutral = neutral_pass(browser, rows)
    down, out, mlp_input = MODULES[family]
    layers = get_layers(browser.model)
    seen: dict[tuple[int, str], list[tuple[torch.Tensor, torch.Tensor]]] = {}
    handles = [
        layer.get_submodule(name).register_forward_hook(
            lambda _module, args, output, key=(index, name): seen.setdefault(key, []).append((args[0][0], output[0])),
        )
        for index, layer in enumerate(layers) for name in (down, out, mlp_input)
    ]
    handles += [
        layer.register_forward_hook(lambda _module, _args, output, key=(index, "block"): seen.setdefault(key, []).append(
            (output[0] if isinstance(output, tuple) else output).squeeze(0).unsqueeze(0).expand(2, -1, -1).unbind(0)))
        for index, layer in enumerate(layers)
    ]
    with torch.inference_mode():
        for row in rows:
            browser.model(input_ids=torch.tensor([row["input_ids"]]), use_cache=False)
    for handle in handles:
        handle.remove()

    def usual_peak(peaks: list[torch.Tensor]) -> torch.Tensor:
        top = torch.stack(peaks).sort(0, descending=True).values[:24]
        return top.sort(0).values[(len(top) - 1) // 2].clamp_min(0)

    ends = [row["content_end"] for row in rows]
    close = dict(rtol=2e-4, atol=2e-6)
    for index, layer in enumerate(layers):
        blocks = torch.stack([output[end] for (_, output), end in zip(seen[index, "block"], ends, strict=True)])
        torch.testing.assert_close(neutral.rows[index], blocks, **close)
        torch.testing.assert_close(neutral.out_mean[index], blocks.mean(0), **close)
        mids = torch.stack([read[end] for (read, _), end in zip(seen[index, mlp_input], ends, strict=True)])
        torch.testing.assert_close(neutral.mid_mean[index], mids.mean(0), **close)
        acts = [act[1:] for act, _ in seen[index, down]]
        torch.testing.assert_close(neutral.neuron_mean[index], torch.cat(acts).mean(0), **close)
        torch.testing.assert_close(neutral.neuron_scale[index], torch.stack([
            usual_peak([act.amax(0) for act in acts]), usual_peak([(-act).amax(0) for act in acts]),
        ]), **close)
        mixes = seen[index, out]
        torch.testing.assert_close(
            neutral.head_mean[index].flatten(), torch.cat([z[1:] for z, _ in mixes]).mean(0), **close)
        projection = layer.get_submodule(out)
        peaks = []
        for z, output in mixes:
            if len(z) <= 16:
                continue
            norms = []
            for head in range(HEADS):
                alone = torch.zeros_like(z)
                alone[:, head * 8:(head + 1) * 8] = z[:, head * 8:(head + 1) * 8]
                write = projection(alone) - projection(torch.zeros_like(z))
                if family == "gemma3_text":
                    norm = layer.post_attention_layernorm
                    write = write * torch.rsqrt(output.pow(2).mean(-1, keepdim=True) + norm.eps) * (1 + norm.weight)
                if family in ("gpt2", "gpt_neox"):  # no later LayerNorm sees a write's mean
                    write = write - write.mean(-1, keepdim=True)
                norms.append(write.norm(dim=-1)[16:].amax())
            peaks.append(torch.stack(norms))
        torch.testing.assert_close(neutral.head_scale[index], usual_peak(peaks), **close)
    assert neutral.documents == len(rows)


def test_embedding_rows_are_what_a_token_adds_to_the_residual(checkpoints: dict[str, Path]) -> None:
    """A model that norms its embeddings is described by the normed rows: statistics of the raw ones
    are a thousand times larger, and give every token the same score."""
    browser = load_browser_model(checkpoints[LENS_FAMILIES[0]])
    spec = browser.spec
    assert spec.embed_norm is None and torch.equal(browser.embedding_rows(), spec.embed_weight.float())
    gain = torch.linspace(0.5, 1.5, WIDTH)
    normed = dataclasses.replace(browser, spec=dataclasses.replace(
        spec, embed_scale=7.0, embed_norm=NormSpec(gain, eps=1e-6),
    ))
    rows = spec.embed_weight.float() * 7.0
    close(normed.embedding_rows() * 7.0, rows / rows.pow(2).mean(-1, keepdim=True).add(1e-6).sqrt() * gain)


# --------------------------------------------------------------------------- unit statistics

@pytest.fixture(scope="module", params=LENS_FAMILIES)
def measured(request: pytest.FixtureRequest, checkpoints: dict[str, Path]) -> tuple[Any, ...]:
    """A model, its embeddings and neutral pass, and a different random matrix for every place."""
    browser = load_browser_model(checkpoints[request.param])
    neutral = neutral_pass(browser, neutral_rows(browser))
    embed = browser.spec.embed_weight
    keep = packs.token_mask(browser.tokenizer, len(embed), torch.full((len(browser.tokenizer),), 5), 1)
    embeddings = EmbeddingStats.build(embed, keep=keep, scale=browser.spec.embed_scale)
    generator = torch.Generator().manual_seed(11)
    matrices = {
        (family, site, direction, layer): torch.eye(WIDTH) + 0.3 * torch.randn(WIDTH, WIDTH, generator=generator)
        for family in "RS" for site in packs.SITES for direction in packs.DIRECTIONS
        for layer in packs.lens_layers(family, site, LAYERS)
    }
    readout = Readout.of(browser.spec, "cpu")
    statistics = [
        layer_statistics(browser.spec, layer, lambda *place: matrices.get(place), readout, embeddings, neutral.rows)
        for layer in range(LAYERS)
    ]
    return request.param, browser, embeddings, neutral, matrices, statistics


def gain(family: str, norm: torch.nn.Module) -> torch.Tensor:
    return 1 + norm.weight if family == "gemma3_text" else norm.weight


def close(actual: torch.Tensor, expected: torch.Tensor) -> None:
    torch.testing.assert_close(actual, expected.to(actual.dtype), rtol=2e-3, atol=2e-4)


def test_neuron_populations_read_through_the_matrix_of_their_input(measured: tuple[Any, ...]) -> None:
    """A write is a vector at the block's output; what a pole fires on is a covector at mid."""
    family, browser, embeddings, _neutral, matrices, statistics = measured
    model = browser.model
    tokens = embeddings.weight.float() * embeddings.scale - embeddings.mean
    for index, layer in enumerate(get_layers(model)):
        mlp = layer.mlp
        writes = mlp.down_proj.weight.T
        if family == "gemma3_text":
            writes = writes * gain(family, layer.post_feedforward_layernorm)
        reads = gain(family, layer.pre_feedforward_layernorm if family == "gemma3_text" else layer.post_attention_layernorm)
        # A gated neuron fires on what opens its gate and pushes its value the pole's way.
        gate, up = (p.weight * reads for p in (mlp.gate_proj, mlp.up_proj))
        unit = [rows / rows.norm(dim=1, keepdim=True) for rows in (gate, up)]
        got = statistics[index]
        with torch.no_grad():
            for name, site, direction, rows in (
                ("writes", "out", "write", writes),
                ("fires+", "mid", "read", unit[0] + unit[1]), ("fires-", "mid", "read", unit[0] - unit[1]),
            ):
                through = matrices.get(("R", site, direction, index))
                x = rows if through is None else rows @ through.T
                logits = model.lm_head(model.model.norm(x))
                close(got[f"R.{name}.lse"], logits.logsumexp(-1))
                close(got[f"R.{name}.mean"], logits.mean(0))
                close(got[f"R.{name}.std"], logits.std(0, correction=0))
                if name == "writes":
                    close(got["R.writes.lse_neg"], (-logits).logsumexp(-1))
                    close(got["R.writes.rho"], torch.rsqrt(x.pow(2).mean(1) + 1e-6))
            u = writes @ matrices["S", "out", "write", index]
            close(got["S.writes.norm"], u.norm(dim=1))
            close(got["S.writes.footprint_std"], (u @ tokens[embeddings.keep].T).std(1, correction=0))
            scores = u / u.norm(dim=1, keepdim=True) @ tokens.T
            close(got["S.writes.mean"], scores.mean(0))
            close(got["S.writes.std"], scores.std(0, correction=0))
            poles = torch.cat([unit[0] + unit[1], unit[0] - unit[1]]) @ matrices["S", "mid", "read", index]
            scores = poles / poles.norm(dim=1, keepdim=True) @ tokens.T
            close(got["S.fires.mean"], scores.mean(0))
            close(got["S.fires.std"], scores.std(0, correction=0))


def test_heads_read_tokens_below_the_block_and_write_at_mid(measured: tuple[Any, ...]) -> None:
    family, browser, embeddings, _neutral, matrices, statistics = measured
    model = browser.model
    kept = embeddings.keep.nonzero().squeeze(1)
    tokens = (embeddings.weight.float() * embeddings.scale - embeddings.mean)[kept]
    unembed = model.lm_head.weight[kept] * gain(family, model.model.norm)
    for index, layer in enumerate(get_layers(model)):
        attention = layer.self_attn
        read = tokens if index == 0 else tokens @ matrices["S", "out", "read", index - 1].T
        value = (read * gain(family, layer.input_layernorm)) @ attention.v_proj.weight.T
        for side, rows, matrix in (
            ("R", unembed, matrices["R", "mid", "write", index]), ("S", tokens, matrices["S", "mid", "write", index].T),
        ):
            own = []
            for head in range(HEADS):
                shared = head // 2  # two query heads to a key-value head
                writes = attention.o_proj.weight[:, head * 8:(head + 1) * 8]
                if family == "gemma3_text":
                    writes = writes * gain(family, layer.post_attention_layernorm)[:, None]
                scores = (rows @ matrix @ writes) @ value[:, shared * 8:(shared + 1) * 8].T
                own.append((scores.diagonal() - scores.mean(0)) / scores.std(0, correction=0))
            close(statistics[index][f"{side}.heads.ov.mean"], torch.stack(own).mean(0))
            close(statistics[index][f"{side}.heads.ov.std"], torch.stack(own).std(0))


def test_head_norm_derivatives_are_the_models_own(measured: tuple[Any, ...]) -> None:
    """Averaged over what enters the block, with the input norm's scale held (the RelP rule)."""
    family, browser, embeddings, neutral, _matrices, statistics = measured
    kept = embeddings.keep.nonzero().squeeze(1)
    for index, layer in enumerate(get_layers(browser.model)):
        entering = embeddings.weight[kept].float() * embeddings.scale if index == 0 else neutral.rows[index - 1]
        attention = layer.self_attn
        for role, projection, norm in (
            ("query", attention.q_proj, attention.q_norm), ("key", attention.k_proj, attention.k_norm),
        ):
            total = 0
            for row in entering:
                held = torch.rsqrt(row.pow(2).mean() + layer.input_layernorm.eps if family == "gemma3_text"
                                   else row.pow(2).mean() + layer.input_layernorm.variance_epsilon)
                total = total + held * torch.autograd.functional.jacobian(
                    lambda x: norm(x.unflatten(0, (-1, 8))).flatten(), projection(row * held * gain(family, layer.input_layernorm)),
                )
            per_head = (total / len(entering)).unflatten(0, (-1, 8)).unflatten(2, (-1, 8))
            expected = torch.stack([per_head[head, :, head] for head in range(len(per_head))])
            close(statistics[index][f"heads.norm_derivative.{role}"], expected)


def test_write_norms_are_whitened_by_the_neutral_rows(measured: tuple[Any, ...]) -> None:
    family, browser, _embeddings, neutral, _matrices, statistics = measured
    for index, layer in enumerate(get_layers(browser.model)):
        writes = layer.mlp.down_proj.weight.T
        if family == "gemma3_text":
            writes = writes * gain(family, layer.post_feedforward_layernorm)
        covariance = torch.cov(neutral.rows[index].double().T, correction=0)
        covariance += covariance.diagonal().mean() * torch.eye(WIDTH)
        expected = ((writes.double() @ torch.linalg.inv(covariance)) * writes.double()).sum(1).sqrt()
        close(statistics[index]["neurons.write_norms"], expected)


def test_split_population_keeps_vocabulary_statistics_apart() -> None:
    names = [
        "R.writes.rho", "R.writes.lse", "R.writes.mean", "R.writes.std", "S.fires.mean",
        "S.fires+.norm", "R.heads.ov.std", "heads.norm_derivative.query", "neurons.write_norms",
    ]
    reads, contrast = split_population({name: torch.zeros(1) for name in names})
    assert sorted(contrast) == ["R.heads.ov.std", "R.writes.mean", "R.writes.std", "S.fires.mean"]
    assert sorted(reads) == [
        "R.writes.lse", "R.writes.rho", "S.fires+.norm", "heads.norm_derivative.query", "neurons.write_norms",
    ]


# --------------------------------------------------------------------------- lenses

@pytest.fixture(scope="module", params=LENS_FAMILIES)
def fitted(request: pytest.FixtureRequest, checkpoints: dict[str, Path]) -> tuple[BrowserModel, RSLenses]:
    browser = load_browser_model(checkpoints[request.param])
    generator = torch.Generator().manual_seed(5)
    documents = [torch.randint(4, len(browser.tokenizer), (48,), generator=generator) for _ in range(4)]
    return browser, fit_rs_lenses(browser.spec, documents, rules="relp", skip_first=16, penultimate_r=False)


@pytest.mark.parametrize("site", packs.SITES)
def test_a_pack_reads_as_core_reads(fitted: tuple[BrowserModel, RSLenses], site: str) -> None:
    """One matrix each stands for core's four reads, for the inputs it is meant for."""
    browser, lenses = fitted
    spec = browser.spec
    embed, unembed = spec.embed_weight.float(), spec.unembed_weight.float()
    kept = torch.arange(len(embed)) >= 4
    final = spec.final_norm.effective_weight(torch.float32)
    inputs = torch.randn(5, WIDTH, generator=torch.Generator().manual_seed(6))
    for layer in packs.lens_layers("R", site, LAYERS):
        for direction, read in (("write", lenses.r_write), ("read", lenses.r_read)):
            matrix = packs.ready_matrix(lenses, "R", site, direction, layer, embed, unembed, kept)
            options = {} if direction == "write" else {"kept": kept}
            close((inputs @ matrix.T * final) @ unembed.T, read(layer, site, inputs, unembed, **options))
    for layer in packs.lens_layers("S", site, LAYERS):
        for direction, read in (("write", lenses.s_write), ("read", lenses.s_read)):
            matrix = packs.ready_matrix(lenses, "S", site, direction, layer, embed, unembed, kept)
            options = {} if direction == "read" else {"kept": kept}
            close(inputs @ matrix @ embed.T, read(layer, site, inputs, embed, **options))


# --------------------------------------------------------------------------- whole packs

def pack_inputs(directory: Path, browser: BrowserModel) -> dict[str, Any]:
    """`hosted-pack-inputs.mjs`'s record for a tiny checkpoint."""
    identity = {
        "sourceModel": "tiny/model", "sourceRevision": "1" * 40, "hiddenSize": WIDTH, "layerMap": list(range(LAYERS)),
        "weightsSha256": packs.sha256_file(directory / "model.safetensors"),
        "tokenizerSha256": packs.sha256_file(directory / "tokenizer.json"),
    }
    return {
        "format": "drowse-pack-inputs-v1", "modelId": "tiny", "runtimeIdentity": identity,
        "runtimeIdentitySha256": packs.canonical_digest(identity), "neutral": {"rows": neutral_rows(browser)},
    }


@pytest.fixture(scope="module")
def prepared(checkpoints: dict[str, Path], tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, Path, Path]:
    """`(model, inputs, lens)`: a tiny model fitted by `fit_lens.py` on made-up documents."""
    root = tmp_path_factory.mktemp("prepared")
    model = checkpoints["qwen3"]
    (root / "inputs.json").write_text(json.dumps(pack_inputs(model, load_browser_model(model))))
    text = "The quick brown fox jumps over the lazy dog, and nobody minds. "
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(fit_lens, "corpus_documents", lambda _record: (text[i % 60:] + text for i in range(40)))
        patch.setattr(fit_lens, "MIN_COUNT_TOKENS", 1000)
        assert fit_lens.main([
            str(model), "--inputs", str(root / "inputs.json"), "--output", str(root / "lens"),
            "--device", "cpu", "--documents", "4", "--sequence-length", "48", "--count-documents", "20",
        ]) == 0
    return model, root / "inputs.json", root / "lens"


@pytest.fixture(scope="module")
def built(prepared: tuple[Path, Path, Path], tmp_path_factory: pytest.TempPathFactory) -> Path:
    model, inputs, lens = prepared
    output = tmp_path_factory.mktemp("packs") / "tiny"
    with pytest.MonkeyPatch.context() as patch:
        words = tmp_path_factory.mktemp("words") / "words.txt"
        words.write_text("# seeds\na\nb\nword\n")
        patch.setattr(packs, "WORD_SEEDS", words)
        assert packs.main([str(model), "--inputs", str(inputs), "--lens", str(lens), "--output", str(output)]) == 0
    return output


def test_lens_packs_hold_one_core_bundle_per_layer_and_input(built: Path, prepared: tuple[Path, Path, Path]) -> None:
    inputs = json.loads(prepared[1].read_text())
    for family, kind in packs.FAMILY_KIND.items():
        pack = built / kind / "packs" / kind
        manifest = json.loads((pack / "manifest.json").read_text())
        assert (manifest["format"], manifest["format_version"], manifest["kind"]) == ("drowse-lens-pack", 8, family)
        assert manifest["model_fingerprint"] == inputs["runtimeIdentitySha256"]
        assert manifest["readout"]["law"] == "canonical"
        assert manifest["bundle"]["sha256"] == packs.sha256_file(prepared[2] / "lens.safetensors")
        assert manifest["bundle"]["meta"]["format"] == "stdlogits.lens.v1"
        assert (manifest["n_prompts"], manifest["seq_len"]) == (4, 48)
        named = {"manifest.json", "ATTRIBUTION.md"}
        for site in packs.SITES:
            entry = manifest["sites"][site]
            assert entry["layers"] == list(range(LAYERS - (family == "R" and site == "out")))
            assert sorted(entry["split_half"]) == [str(layer) for layer in entry["layers"]]
            matrices = {}
            for direction in packs.DIRECTIONS:
                for layer in entry["layers"]:
                    name = entry[direction]["tensor_files"][str(layer)]
                    assert entry[direction]["tensor_sha256"][str(layer)] == packs.sha256_file(pack / name)
                    tensors, meta = load_bundle(pack / name)
                    assert (tensors[f"layer_{layer}"].dtype, tensors["column_scale"].dtype) == (torch.float16, torch.float32)
                    matrices[direction, layer] = tensors[f"layer_{layer}"].float() * tensors["column_scale"]
                    assert matrices[direction, layer].shape == (WIDTH, WIDTH)
                    assert (meta.kind, meta.extra["site"], meta.extra["input"], meta.extra["layer"]) == (family, site, direction, layer)
                    named.add(name)
            for layer in entry["layers"]:
                assert not torch.allclose(matrices["write", layer], matrices["read", layer], rtol=1e-3)
        assert named <= {path.name for path in pack.iterdir()}
        assert "HuggingFaceFW/fineweb-edu" in (pack / "ATTRIBUTION.md").read_text()


def test_halved_keeps_every_column_of_a_matrix_fp16_cannot_hold() -> None:
    columns = torch.logspace(-9, 9, 64)
    matrix = torch.randn(256, 64, generator=torch.Generator().manual_seed(0)) * columns
    matrix[:, 5] = 0
    half, scale = packs.halved(matrix)
    assert half.dtype == torch.float16 and bool(torch.isfinite(half).all())
    error = (half.float() * scale - matrix).abs().amax(0)
    assert bool((error <= matrix.abs().amax(0) * 2**-11).all())


def test_s_pack_records_the_tokens_it_ranks(built: Path, prepared: tuple[Path, Path, Path]) -> None:
    pack = built / "slens/packs/slens"
    record = json.loads((pack / "embedding-statistics.json").read_text())
    counts = load_file(prepared[2] / "token-counts.safetensors")["counts"]
    words = torch.frombuffer(bytearray((pack / record["mask_file"]).read_bytes()), dtype=torch.uint32).to(torch.int64)
    keep = torch.stack([words[token >> 5] >> (token & 31) & 1 for token in range(record["vocab_rows"])]).bool()
    assert keep[3:].equal(counts[3:] >= 1) and not keep[:3].any()
    assert record["mask"] == {"source": "corpus", "kept": int(keep.sum()), "detail": record["mask"]["detail"]}
    assert record["mask_sha256"] == hashlib.sha256(bytes(keep.tolist())).hexdigest()
    embed = load_browser_model(prepared[0]).spec.embed_weight[keep]
    tensors = load_file(pack / record["tensor_file"])
    close(tensors["mean_E"], embed.mean(0))
    close(tensors["sigma_E"], torch.cov(embed.T, correction=0))


def test_units_pack_binds_what_it_averages_over(built: Path) -> None:
    pack = built / "units/packs/units"
    record = json.loads((pack / "units.json").read_text())
    identities = {
        f"{family.lower()}_lens_identity": packs.canonical_digest(json.loads((built / kind / "packs" / kind / "manifest.json").read_text()))
        for family, kind in packs.FAMILY_KIND.items()
    }
    statistics = json.loads((built / "slens/packs/slens/embedding-statistics.json").read_text())
    core = json.loads((built / "core/neutral-statistics.json").read_text())
    assert record["binding"] == {
        **identities, "embedding_statistics_sha256": packs.canonical_digest(statistics), "neutral": core["neutral"],
    }
    assert sorted(record["layers"]) == [str(layer) for layer in range(LAYERS)]
    for entry in record["layers"].values():
        for part in entry.values():
            assert part["sha256"] == packs.sha256_file(pack / part["file"])
            tensors = load_file(pack / part["file"])
            assert {name: value.numel() for name, value in tensors.items()} == {
                name: int(torch.tensor(shape).prod()) for name, shape in part["shapes"].items()
            }
            assert all(value.ndim <= 2 for value in tensors.values())
    assert core["neutral_rows"] == {"file": "neutral-rows.safetensors", "rows": 30}
    assert core["neutral"]["rows_sha256"] == packs.sha256_file(built / "core/neutral-rows.safetensors")


def publish_core(built: Path, core: Path) -> Path:
    """`built`'s core as a published pack holds it: its rows gone, their whitener in their place."""
    (core / "2048").mkdir(parents=True)
    record = json.loads((built / "core/neutral-statistics.json").read_text())
    tensors = {}
    for name, rows in load_file(built / "core/neutral-rows.safetensors").items():
        mean = rows.double().mean(0)
        eigenvalues, vectors = torch.linalg.eigh((rows.double() - mean).T @ (rows.double() - mean) / len(rows))
        for part, value in (("mean", mean), ("eigenvalues", eigenvalues), ("basis", vectors.T)):
            tensors[f"{name}.{part}"] = value.float().contiguous()
    save_file(tensors, core / "2048/neutral-whitener.safetensors")
    record["whitener"] = {"tensors_sha256": {"2048": packs.sha256_file(core / "2048/neutral-whitener.safetensors")}}
    (core / "neutral-statistics.json").write_text(json.dumps(record))
    return core


def test_units_bind_a_published_core_pack_they_reproduce(
    built: Path, prepared: tuple[Path, Path, Path], tmp_path: Path, monkeypatch: pytest.MonkeyPatch,
) -> None:
    model, inputs, lens = prepared
    core = publish_core(built, tmp_path / "core")
    build = lambda name: packs.build(  # noqa: E731
        load_browser_model(model), packs.load_inputs(inputs), packs.load_lens(lens, packs.load_inputs(inputs)),
        tmp_path / name, ["jlens", "slens", "units"], words=["a"], core_pack=core,
    )
    pass_again = packs.neutral_pass

    def nudged(scale: float) -> Any:
        def run(*args: Any) -> Any:
            neutral = pass_again(*args)
            return dataclasses.replace(neutral, rows=neutral.rows * (1 + scale))
        return run

    # Another machine's last bits pass; another pass does not.
    monkeypatch.setattr(packs, "neutral_pass", nudged(1e-6))
    build("near")
    assert not (tmp_path / "near/core").exists()
    record = json.loads((tmp_path / "near/units/packs/units/units.json").read_text())
    assert record["binding"]["neutral"] == json.loads((core / "neutral-statistics.json").read_text())["neutral"]
    assert record["neutral_rows"]["recomputed"] is True
    assert 0 < record["neutral_rows"]["largest_relative_error"]["covariance"] < 1e-5
    monkeypatch.setattr(packs, "neutral_pass", nudged(1e-3))
    with pytest.raises(packs.PackBuildError, match="do not reproduce"):
        build("far")
    assert not (tmp_path / "far").exists()


def test_browser_vocabulary_keeps_the_single_token_words(built: Path, prepared: tuple[Path, Path, Path]) -> None:
    pack = built / "jlens/packs/jlens"
    record = json.loads((pack / "browser-vocabulary.json").read_text())
    assert [(entry["word"], entry["row"]) for entry in record["words"]] == [("a", 0), ("b", 1)]
    browser = load_browser_model(prepared[0])
    rows = load_file(pack / record["tensor_file"])["unembedding"]
    assert torch.equal(rows, browser.spec.unembed_weight[[entry["token_id"] for entry in record["words"]]])


def test_builder_refuses_what_does_not_belong_together(prepared: tuple[Path, Path, Path], tmp_path: Path) -> None:
    model, inputs_path, lens_path = prepared
    browser, inputs = load_browser_model(model), packs.load_inputs(inputs_path)
    other = {**inputs, "runtimeIdentity": {**inputs["runtimeIdentity"], "weightsSha256": "0" * 64}}
    with pytest.raises(packs.PackBuildError, match="other weights"):
        packs.load_lens(lens_path, other)
    lens = packs.load_lens(lens_path, inputs)
    with pytest.raises(packs.PackBuildError, match="lens packs and the core statistics"):
        packs.build(browser, inputs, lens, tmp_path / "units", ["units"])
    with pytest.raises(packs.PackBuildError, match="fitted lens"):
        packs.build(browser, inputs, None, tmp_path / "jlens", ["jlens"])
    with pytest.raises(packs.PackBuildError, match="exists"):
        packs.build(browser, inputs, None, tmp_path, ["core"])
    # A build that fails leaves nothing behind.
    with pytest.raises(packs.PackBuildError, match="no lens seed word"):
        packs.build(browser, inputs, lens, tmp_path / "words", ["jlens"], words=["many"])
    assert list(tmp_path.iterdir()) == []


def test_core_statistics_need_no_lens(checkpoints: dict[str, Path], tmp_path: Path) -> None:
    directory = checkpoints["gpt2"]
    browser = load_browser_model(directory)
    packs.build(browser, pack_inputs(directory, browser), None, tmp_path / "core", ["core"])
    assert sorted(path.name for path in (tmp_path / "core/core").iterdir()) == [
        "neutral-rows.safetensors", "neutral-statistics.json", "neutral-statistics.safetensors",
    ]


# --------------------------------------------------------------------------- pieces

def test_mask_words_set_bit_v_of_word_v_over_32() -> None:
    keep = torch.zeros(70, dtype=torch.bool)
    keep[[0, 31, 32, 69]] = True
    words = packs.mask_words(keep)
    assert words.dtype == torch.uint32
    assert words.to(torch.int64).tolist() == [1 | (1 << 31), 1, 1 << 5]


def test_token_mask_drops_what_no_read_should_rank(checkpoints: dict[str, Path]) -> None:
    tokenizer = load_browser_model(checkpoints["qwen3"]).tokenizer
    size = len(tokenizer)
    counts = torch.full((size,), 3)
    rare, letter = (tokenizer.convert_tokens_to_ids(piece) for piece in "zq")
    counts[rare] = 2
    keep = packs.token_mask(tokenizer, size + 5, counts, 3)
    assert keep[letter] and not keep[rare]
    assert not keep[:3].any() and not keep[size:].any()
    # A lone byte of a longer character decodes to U+FFFD.
    assert not keep[tokenizer.encode("é", add_special_tokens=False)].any()


def test_an_unapproved_corpus_ships_no_pack(tmp_path: Path) -> None:
    record = json.loads(packs.LENS_CORPUS.read_text())
    record["attributionApproval"]["reviewStatus"] = "pending"
    path = tmp_path / "corpus.json"
    path.write_text(json.dumps(record))
    with pytest.raises(packs.PackBuildError, match="not approved"):
        packs.corpus_attribution(path)


def test_lens_corpus_is_read_as_its_spec_says(checkpoints: dict[str, Path], monkeypatch: pytest.MonkeyPatch) -> None:
    record = json.loads(packs.LENS_CORPUS.read_text())
    calls = []

    class Datasets:
        @staticmethod
        def load_dataset(repository: str, config: str, **options: Any) -> list[dict[str, str]]:
            calls.append((repository, config, options))
            return [{"text": "  "}, {"text": " short "}, {"text": "x" * 5000}, {"text": "y" * 30}]

    monkeypatch.setitem(sys.modules, "datasets", Datasets)
    documents = list(fit_lens.corpus_documents(record))
    assert [len(text) for text in documents] == [5, 4000, 30]
    (repository, config, options), = calls
    assert record["corpusSpec"].startswith(f"hf:{repository}/{config}@{options['revision']};")
    assert (options["split"], options["streaming"]) == ("train", True)

    tokenizer = load_browser_model(checkpoints["gpt2"]).tokenizer
    assert [len(row) for row in fit_lens.lens_documents(tokenizer, documents, 2, 128)] == [128, 30]
    with pytest.raises(ValueError, match="2 usable documents"):
        fit_lens.lens_documents(tokenizer, documents, 3, 128)
    counts, total = fit_lens.count_tokens(tokenizer, documents, batch=2)
    assert (total, int(counts.sum()), int(counts[tokenizer.convert_tokens_to_ids("x")])) == (3, 4035, 4000)
