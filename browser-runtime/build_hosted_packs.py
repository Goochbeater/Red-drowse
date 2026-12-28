#!/usr/bin/env python3
"""The hosted lens, units and core-statistics packs of one model, from its weights and raw lenses.

- ``jlens`` (the R family) and ``slens`` (the S family): at every layer's output and after its
  mixer, the lens as core's readout law reads it (``rslens``), one matrix for inputs that are
  vectors and one for inputs that are covectors.  R's comes with the curated browser vocabulary,
  S's with the statistics of the token embeddings it scores against.
- ``units``: per layer, the reads of its neurons and heads that a browser cannot afford to take
  (``unit_statistics.py``), taken through the matrices the two lens packs ship.
- ``core``: what the neutral pass measures (``neutral_pass.py``), and its rows, which the core
  pack's whitener is fitted from.

``MODEL_DIR`` is the converted model the browser runs.  ``--inputs`` is what
``webui/scripts/hosted-pack-inputs.mjs`` wrote for it: the identity every pack binds, checked
against the runtime lock, and the neutral rows as the app renders them.  ``--lens`` is
``fit_lens.py``'s output.  A raw lens is never shipped: its Hessians and covariances are too large
for a browser, so the law is applied here and each pack names the bundle it came from.

``build-hosted-packs.sh`` runs this, assembles each pack and reads it back through the app.
Nothing is published from here.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import math
import re
import shutil
import sys
import uuid
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import torch
from browser_model import BrowserModel, load_browser_model
from neutral_pass import NeutralPass, neutral_pass
from rslens import LensBundleMeta, RSLenses, load_rs_lenses, save_bundle
from rslens.units import EmbeddingStats
from safetensors.torch import load_file, save_file
from unit_statistics import NULL_SHARE, LensMatrix, Readout, layer_statistics, split_population

HERE = Path(__file__).resolve().parent
FORMAT = "drowse-hosted-packs-v2"
KINDS = ("jlens", "slens", "units", "core")
FAMILY_KIND = {"R": "jlens", "S": "slens"}
SITES = ("out", "mid")
DIRECTIONS = ("write", "read")
COLUMN_SCALE = "column_scale"
EMBEDDING_STATISTICS = "embedding-statistics"
UNITS_MODEL = "units-model.safetensors"
CORE_STATISTICS = "neutral-statistics"
NEUTRAL_ROWS = "neutral-rows.safetensors"
NEUTRAL_CAPTURE_VERSION = 2
#: How far rows recomputed on another machine may sit from a published whitener: fp32 forwards
#: agree to about 7e-6.
NEUTRAL_TOLERANCE = 5e-5
VOCABULARY_FORMAT = "drowse-jlens-vocabulary-v2"
WORD_SEEDS = HERE / "release-corpus" / "jlens-word-seeds.txt"
#: The corpus every hosted lens is fitted on, and its approved attribution, which travels with
#: every lens and units pack.
LENS_CORPUS = HERE / "release-corpus" / "native-lens-corpus.json"
ATTRIBUTION = "ATTRIBUTION.md"
BYTE_PIECE = re.compile(r"<0x[0-9A-Fa-f]{2}>")


class PackBuildError(RuntimeError):
    """The inputs do not make a complete, consistent pack."""


# --------------------------------------------------------------------------- files

def sha256_file(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def canonical_digest(value: Any) -> str:
    """sha256 of sorted-key, compact JSON (Python's ``json.dumps``)."""
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def write_json(path: Path, value: Any) -> None:
    path.write_text(json.dumps(value, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def save_tensors(path: Path, tensors: Mapping[str, torch.Tensor]) -> tuple[str, dict[str, list[int]]]:
    """Save finite fp32 tensors as the browser's safetensors reader takes them (rank 1 or 2: a
    deeper tensor is stored row-major as ``[prod(shape[:-1]), shape[-1]]``); returns the file's
    sha256 and each tensor's own shape, which the pack's JSON records."""
    host: dict[str, torch.Tensor] = {}
    shapes: dict[str, list[int]] = {}
    for name, value in sorted(tensors.items()):
        value = value.detach().to("cpu", torch.float32).contiguous()
        if value.ndim == 0 or not bool(torch.isfinite(value).all()):
            raise PackBuildError(f"{path.name}: {name} is a scalar or not finite")
        shapes[name] = list(value.shape)
        host[name] = value.reshape(-1, value.shape[-1]).clone() if value.ndim > 2 else value.clone()
    save_file(host, str(path))
    return sha256_file(path), shapes


def corpus_attribution(path: Path = LENS_CORPUS) -> str:
    """The notice a lens or units pack ships, from the approved corpus record; an unapproved
    record builds no pack."""
    record = json.loads(path.read_text(encoding="utf-8"))
    approval = record.get("attributionApproval")
    if not isinstance(approval, dict) or approval.get("reviewStatus") != "approved" or not approval.get("attribution"):
        raise PackBuildError(f"{path.name}: the corpus attribution is not approved")
    dataset = record["dataset"]
    return (
        "# Corpus attribution\n\n"
        "The lenses this pack was built from are fitted on the corpus below, over the weights the\n"
        "browser runs. The pack holds fitted matrices and statistics, not corpus text.\n\n"
        f"{approval['attribution']}\n\n"
        f"- Dataset: {dataset['url']} ({dataset['config']}, revision {dataset['revision']})\n"
        f"- License: {dataset['license']}\n"
        f"- Corpus: `{record['corpusSpec']}`\n"
    )


# --------------------------------------------------------------------------- inputs

def load_inputs(path: Path) -> dict[str, Any]:
    """``hosted-pack-inputs.mjs``'s record: the model's identity and its neutral rows."""
    record = json.loads(path.read_text(encoding="utf-8"))
    if record.get("format") != "drowse-pack-inputs-v1" or len(record.get("runtimeIdentitySha256", "")) != 64:
        raise PackBuildError(f"{path} is not a pack inputs record")
    return record


@dataclass(frozen=True, eq=False)
class RawLens:
    """``fit_lens.py``'s output: the raw bundle and the corpus's token counts."""

    lenses: RSLenses
    meta: LensBundleMeta
    sha256: str
    counts: torch.Tensor
    counted: Mapping[str, Any]


def load_lens(directory: Path, inputs: Mapping[str, Any]) -> RawLens:
    bundle = directory / "lens.safetensors"
    lenses, meta = load_rs_lenses(bundle)
    identity = inputs["runtimeIdentity"]
    fitted = meta.extra.get("model", {})
    if fitted.get("weights_sha256") != identity["weightsSha256"] or fitted.get("tokenizer_sha256") != identity["tokenizerSha256"]:
        raise PackBuildError("the lens was fitted on other weights or another tokenizer than this model's")
    layers = len(identity["layerMap"])
    if (lenses.n_layers, lenses.d_model, lenses.r_target_layer) != (layers, identity["hiddenSize"], layers - 1):
        raise PackBuildError("the lens does not cover every layer of this model up to its last block")
    counted = json.loads((directory / "token-counts.json").read_text(encoding="utf-8"))
    counts = load_file(directory / "token-counts.safetensors")["counts"]
    return RawLens(lenses, meta, sha256_file(bundle), counts, counted)


# --------------------------------------------------------------------------- embedding statistics

def tokenizer_fingerprint(tokenizer: Any) -> str:
    """The vocabulary size and a digest of every ``(piece, id)`` pair, added tokens included."""
    vocabulary = sorted(tokenizer.get_vocab().items(), key=lambda item: (item[1], item[0]))
    digest = hashlib.sha256(json.dumps(vocabulary, ensure_ascii=False).encode("utf-8")).hexdigest()
    return f"{len(tokenizer)}:{digest[:16]}"


def token_mask(tokenizer: Any, rows: int, counts: torch.Tensor, min_count: int) -> torch.Tensor:
    """``[rows]`` bool: the tokens an S read ranks.  It drops special and added tokens, byte
    pieces and partial UTF-8, rows past the tokenizer, and tokens the corpus holds fewer than
    ``min_count`` times: a token a model hardly saw has an undertrained embedding, whose
    footprint would top the early layers' reads."""
    size = min(rows, len(tokenizer))
    keep = torch.zeros(rows, dtype=torch.bool)
    keep[:size] = True
    dropped = {*tokenizer.all_special_ids, *tokenizer.added_tokens_decoder}
    keep[[token for token in dropped if token < rows]] = False
    pieces = tokenizer.batch_decode([[token] for token in range(size)])
    spelled = tokenizer.convert_ids_to_tokens(list(range(size)))
    for token, (piece, raw) in enumerate(zip(pieces, spelled, strict=True)):
        if "\ufffd" in piece or BYTE_PIECE.fullmatch(raw or ""):
            keep[token] = False
    counted = min(rows, counts.numel())
    keep[:counted] &= counts[:counted] >= min_count
    keep[counted:] = False
    return keep


def mask_words(keep: torch.Tensor) -> torch.Tensor:
    """``[V]`` bool → ``[ceil(V/32)]`` uint32 words, bit ``v & 31`` of word ``v >> 5``
    set when ``v`` is kept (the bitmap ``BlockSitesEmbeddingStatistics.mask`` reads)."""
    bits = keep.to("cpu", torch.bool).reshape(-1)
    words = math.ceil(bits.numel() / 32)
    padded = torch.zeros(words * 32, dtype=torch.int64)
    padded[: bits.numel()] = bits.to(torch.int64)
    weights = torch.tensor([1 << i for i in range(32)], dtype=torch.int64)
    return (padded.reshape(words, 32) * weights).sum(dim=1).to(torch.uint32)


def write_embedding_statistics(
    pack: Path, browser: BrowserModel, embeddings: EmbeddingStats, lens: RawLens, inputs: Mapping[str, Any],
) -> str:
    """The S pack's token mask, embedding mean and covariance; returns the record's digest."""
    keep = embeddings.keep.cpu()
    words = mask_words(keep)
    # Raw little-endian u32 words: the browser's safetensors reader is fp32 only.
    mask_file = pack / f"{EMBEDDING_STATISTICS}.mask.u32"
    mask_file.write_bytes(words.to(torch.int64).numpy().astype("<u4").tobytes())
    tensor = pack / f"{EMBEDDING_STATISTICS}.safetensors"
    digest, _ = save_tensors(tensor, {"mean_E": embeddings.mean, "sigma_E": embeddings.cov})
    counted = lens.counted
    record = {
        "format": "drowse-s-embedding-statistics-v1",
        "runtime_identity_sha256": inputs["runtimeIdentitySha256"],
        "vocab_rows": keep.numel(),
        "d_emb": embeddings.mean.numel(),
        "embedding_scale": embeddings.scale,
        "mask": {
            "source": "corpus", "kept": embeddings.n_kept,
            "detail": f"corpus counts over {counted['tokens']:,} tokens of {counted['corpus']}, kept at {counted['min_count']}+",
        },
        "mask_sha256": hashlib.sha256(keep.to(torch.uint8).numpy().tobytes()).hexdigest(),
        "mask_file": mask_file.name,
        "mask_words": words.numel(),
        "mask_file_sha256": sha256_file(mask_file),
        # What an `slens/` probe's digest binds: the counts and their threshold.
        "mask_digest": hashlib.sha256(
            lens.counts.to(torch.int64).contiguous().numpy().tobytes() + f"|{counted['min_count']}".encode(),
        ).hexdigest()[:16],
        "tokenizer_fingerprint": tokenizer_fingerprint(browser.tokenizer),
        # The browser reads the mask only for this tokenizer.
        "tokenizer_sha256": inputs["runtimeIdentity"]["tokenizerSha256"],
        "tensor_file": tensor.name,
        "tensor_sha256": digest,
    }
    write_json(pack / f"{EMBEDDING_STATISTICS}.json", record)
    return canonical_digest(record)


# --------------------------------------------------------------------------- lens packs

def lens_layers(family: str, site: str, n_layers: int) -> range:
    """R stops one short of the last block's output, whose read is the logit lens."""
    return range(n_layers - 1 if (family, site) == ("R", "out") else n_layers)


def ready_matrix(
    lenses: RSLenses, family: str, site: str, direction: str, layer: int,
    embed: torch.Tensor, unembed: torch.Tensor, kept: torch.Tensor,
) -> torch.Tensor:
    """The matrix core's readout law reads ``direction`` inputs through, in the packs' row
    convention: R reads ``x`` as ``x @ M.T``, S as ``x @ M``.

    An input that already is what the lens takes (a vector for R, a covector for S) goes through
    the lens conditioned by its Hessians; the other goes through the raw lens after the metric
    that turns it into one.
    """
    if family == "R":
        if direction == "write":
            return lenses.r_conditioned(site, layer, device=unembed.device)
        raw = lenses.R_out if site == "out" else lenses.R_mid
        return raw[layer] @ lenses.read_metric(site, layer, unembed, kept=kept)
    if direction == "read":
        return lenses.s_conditioned(site, layer, device=embed.device)
    raw = lenses.S_out if site == "out" else lenses.S_mid
    return lenses.polar(site, layer, embed, kept=kept).T @ raw[layer]


def write_lens_pack(
    pack: Path, family: str, lens: RawLens, inputs: Mapping[str, Any],
    embed: torch.Tensor, unembed: torch.Tensor, kept: torch.Tensor, say: Any,
) -> str:
    """Every matrix of ``family``, one ``stdlogits.lens.v1`` file each, and ``manifest.json``;
    returns the pack's lens identity."""
    identity, meta = inputs["runtimeIdentity"], lens.meta
    n_layers = lens.lenses.n_layers
    sites: dict[str, Any] = {}
    for site in SITES:
        layers = lens_layers(family, site, n_layers)
        entry: dict[str, Any] = {
            "layers": list(layers),
            "split_half": {str(layer): meta.split_half[f"{family}_{site}"][layer] for layer in layers},
        }
        for direction in DIRECTIONS:
            files: dict[str, str] = {}
            digests: dict[str, str] = {}
            for layer in layers:
                matrix = ready_matrix(lens.lenses, family, site, direction, layer, embed, unembed, kept)
                if not bool(torch.isfinite(matrix).all()):
                    raise PackBuildError(f"{family} {site} {direction} at layer {layer} is not finite")
                name = f"{site}.{direction}.layer-{layer}.safetensors"
                half, scale = halved(matrix)
                save_bundle(pack / name, {f"layer_{layer}": half, COLUMN_SCALE: scale}, LensBundleMeta(
                    rules=meta.rules, rules_hash=meta.rules_hash, kind=family, target_layer=meta.target_layer,
                    skip_first=meta.skip_first, doc_weighting=meta.doc_weighting, n_docs=meta.n_docs,
                    d_model=meta.d_model, n_layers=meta.n_layers,
                    extra={"site": site, "input": direction, "layer": layer, "bundle_sha256": lens.sha256},
                ))
                files[str(layer)] = name
                digests[str(layer)] = sha256_file(pack / name)
            entry[direction] = {"tensor_files": files, "tensor_sha256": digests}
            say(f"{FAMILY_KIND[family]}: {site} {direction}, {len(files)} layers")
        sites[site] = entry
    corpus = meta.extra["corpus"]
    manifest = {
        "format": "drowse-lens-pack",
        "format_version": 8,
        "kind": family,
        "dtype": "float16",
        "d_model": lens.lenses.d_model,
        "n_prompts": corpus["documents"],
        "seq_len": corpus["sequence_length"],
        "model_fingerprint": inputs["runtimeIdentitySha256"],
        "model_source_fingerprint": identity["sourceRevision"],
        "model_layer_count": n_layers,
        "bundle": {"sha256": lens.sha256, "meta": json.loads(meta.to_metadata()["meta"])},
        "readout": {"law": "canonical", "rslens": importlib.metadata.version("rslens")},
        "sites": sites,
    }
    write_json(pack / "manifest.json", manifest)
    return canonical_digest(manifest)


def halved(matrix: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    """``matrix`` in fp16 and the fp32 ``[d]`` powers of two its columns were divided by, chosen so
    that each column's largest entry lands in [2^14, 2^15), near the top of fp16's range: an R read
    matrix holds entries past 1e9 beside columns a million times smaller."""
    matrix = matrix.float()
    scale = torch.exp2(torch.frexp(matrix.abs().amax(0).clamp_min(1e-30)).exponent.float() - 15)
    return (matrix / scale).half(), scale


def shipped_matrices(root: Path, n_layers: int, device: str) -> LensMatrix:
    """The lens packs' own files as ``unit_statistics`` reads them, so a units pack averages over
    exactly what the browser reads with."""
    def matrix(family: str, site: str, direction: str, layer: int) -> torch.Tensor | None:
        if layer not in lens_layers(family, site, n_layers):
            return None
        kind = FAMILY_KIND[family]
        path = root / kind / "packs" / kind / f"{site}.{direction}.layer-{layer}.safetensors"
        stored = load_file(path, device=device)
        return stored[f"layer_{layer}"].float() * stored[COLUMN_SCALE]
    return matrix


def write_browser_vocabulary(pack: Path, browser: BrowserModel, words: Iterable[str] | None = None) -> int:
    """The R pack's curated words: each seed word that is one token, with its unembedding row."""
    if words is None:
        words = [
            line.strip() for line in WORD_SEEDS.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.startswith("#")
        ]
    unembed = browser.spec.unembed_weight
    entries: list[dict[str, Any]] = []
    rows: list[torch.Tensor] = []
    for word in words:
        for candidate in (f" {word}", word):
            ids = browser.tokenizer.encode(candidate, add_special_tokens=False)
            if len(ids) == 1 and browser.tokenizer.decode(ids).strip() == word:
                break
        else:
            continue
        if ids[0] >= len(unembed) or any(entry["token_id"] == ids[0] for entry in entries):
            continue
        entries.append({"word": word, "row": len(entries), "token_id": ids[0]})
        rows.append(unembed[ids[0]])
    if not entries:
        raise PackBuildError("no lens seed word is a single token for this tokenizer")
    tensor = pack / "browser-vocabulary.safetensors"
    digest, _ = save_tensors(tensor, {"unembedding": torch.stack(rows)})
    write_json(pack / "browser-vocabulary.json", {
        "format": VOCABULARY_FORMAT,
        "hidden_size": unembed.shape[1],
        "tensor_file": tensor.name,
        "tensor_sha256": digest,
        "words": entries,
    })
    return len(entries)


# --------------------------------------------------------------------------- units

def write_units_pack(
    pack: Path, browser: BrowserModel, lens: LensMatrix, embeddings: EmbeddingStats,
    neutral: NeutralPass, binding: Mapping[str, Any], inputs: Mapping[str, Any], say: Any,
    recomputed: Mapping[str, Any] | None = None,
) -> None:
    """Per layer ``reads.layer-L`` and ``contrast.layer-L``, the null basis, and ``units.json``,
    which binds the lens packs, the embedding statistics and the neutral pass they average over."""
    spec = browser.spec
    readout = Readout.of(spec, embeddings.weight.device)
    entries: dict[str, Any] = {}
    for layer in range(spec.n_layers):
        statistics = layer_statistics(spec, layer, lens, readout, embeddings, neutral.rows)
        entry: dict[str, Any] = {}
        for part, tensors in zip(("reads", "contrast"), split_population(statistics), strict=True):
            name = f"{part}.layer-{layer}.safetensors"
            digest, shapes = save_tensors(pack / name, tensors)
            entry[part] = {"file": name, "sha256": digest, "shapes": shapes}
        entries[str(layer)] = entry
        say(f"units: layer {layer}")
    null = readout.null_basis()
    digest, _ = save_tensors(pack / UNITS_MODEL, {"null_basis": null})
    attention, mlp = spec.blocks[0].mixer, spec.blocks[0].mlp
    write_json(pack / "units.json", {
        "format": "drowse-units-pack-v2",
        "runtime_identity_sha256": inputs["runtimeIdentitySha256"],
        "binding": dict(binding),
        "model_layer_count": spec.n_layers,
        "d_model": spec.d_model,
        "d_ff": mlp.wd.shape[1],
        "n_heads": attention.n_heads,
        "head_dim": attention.head_dim,
        "null": {"rank": null.shape[1], "share": NULL_SHARE, "file": UNITS_MODEL, "key": "null_basis", "sha256": digest},
        "head_kept": {
            "count": int(embeddings.keep[: len(readout.unembed)].sum()), "unembedding_rows": len(readout.unembed),
            "rule": "the S mask's kept ids below the unembedding's rows",
        },
        "layers": entries,
        **({} if recomputed is None else {"neutral_rows": dict(recomputed)}),
    })


# --------------------------------------------------------------------------- core statistics

def write_core_statistics(core: Path, neutral: NeutralPass, inputs: Mapping[str, Any]) -> dict[str, Any]:
    """``neutral-statistics.*`` and the pass's rows; returns the identity a units pack binds."""
    tensor = core / f"{CORE_STATISTICS}.safetensors"
    digest, shapes = save_tensors(tensor, {
        name: getattr(neutral, name)
        for name in ("neuron_mean", "neuron_scale", "head_mean", "head_scale", "mid_mean", "out_mean")
    })
    rows_digest, _ = save_tensors(core / NEUTRAL_ROWS, {f"layer_{layer}": rows for layer, rows in enumerate(neutral.rows)})
    capture = {"capture_version": NEUTRAL_CAPTURE_VERSION, "rows": inputs["neutral"]["rows"]}
    identity = {
        "capture_sha256": canonical_digest(capture), "n_prompts": neutral.documents,
        "weights_sha256": inputs["runtimeIdentity"]["weightsSha256"],
    }
    identity = {**identity, "sha256": canonical_digest(identity), "rows_sha256": rows_digest}
    write_json(core / f"{CORE_STATISTICS}.json", {
        "format": "drowse-neutral-statistics-v1",
        "runtime_identity_sha256": inputs["runtimeIdentitySha256"],
        "model_layer_count": len(neutral.rows),
        "n_documents": neutral.documents,
        "neutral": identity,
        "neutral_rows": {"file": NEUTRAL_ROWS, "rows": neutral.documents},
        "shapes": shapes,
        "tensor_file": tensor.name,
        "tensor_sha256": digest,
    })
    return identity


def published_neutral(core: Path, neutral: NeutralPass, inputs: Mapping[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """The neutral identity of a published core pack, for a units pack built over ``neutral``, the
    same pass run again, and the note the pack carries about it.  The published rows are not kept,
    and a forward on another machine differs in its last bits, so the rows are held to the whitener
    fitted from the published ones instead: each layer's mean and covariance."""
    record = json.loads((core / f"{CORE_STATISTICS}.json").read_text(encoding="utf-8"))
    capture = {"capture_version": NEUTRAL_CAPTURE_VERSION, "rows": inputs["neutral"]["rows"]}
    if (
        record["runtime_identity_sha256"] != inputs["runtimeIdentitySha256"]
        or record["neutral"]["capture_sha256"] != canonical_digest(capture)
    ):
        raise PackBuildError(f"{core} was measured on another model or other neutral rows")
    context = min(record["whitener"]["tensors_sha256"], key=int)
    path = core / context / "neutral-whitener.safetensors"
    if sha256_file(path) != record["whitener"]["tensors_sha256"][context]:
        raise PackBuildError(f"{path} is not the whitener its core pack names")
    whitener = load_file(path)
    errors = {"mean": 0.0, "covariance": 0.0}
    for layer, rows in enumerate(neutral.rows.double()):
        mean, basis, eigenvalues = (whitener[f"layer_{layer}.{part}"].double() for part in ("mean", "basis", "eigenvalues"))
        centred = rows - rows.mean(0)
        covariance = basis.T @ (eigenvalues[:, None] * basis)
        for name, ours, theirs in (("mean", rows.mean(0), mean), ("covariance", centred.T @ centred / len(rows), covariance)):
            errors[name] = max(errors[name], float((ours - theirs).norm() / theirs.norm()))
    if max(errors.values()) > NEUTRAL_TOLERANCE:
        raise PackBuildError(f"the neutral rows do not reproduce {core}'s whitener: {errors}")
    return record["neutral"], {
        "recomputed": True, "largest_relative_error": errors,
        "detail": "the neutral pass run again; its rows reproduce the bound core pack's whitener to these errors, not bit for bit",
    }


# --------------------------------------------------------------------------- driver

def build(
    browser: BrowserModel, inputs: Mapping[str, Any], lens: RawLens | None, output: Path, kinds: Iterable[str],
    device: str = "cpu", words: Iterable[str] | None = None, say: Any = lambda message: None,
    core_pack: Path | None = None,
) -> dict[str, Any]:
    """Build ``kinds`` into ``output`` (which must not exist), through a partial directory renamed
    at the end; returns the build record.  The model stays where it is loaded; lens and unit
    arithmetic runs on ``device``.  With ``core_pack``, a published core pack, no core statistics
    are written and the units bind that pack's."""
    kinds = set(kinds)
    if not kinds or not kinds <= set(KINDS):
        raise PackBuildError(f"unknown pack kinds {sorted(kinds)}")
    if core_pack is not None and kinds != set(KINDS) - {"core"}:
        raise PackBuildError("a published core pack goes with the lens and units packs built beside it")
    if "units" in kinds and core_pack is None and kinds != set(KINDS):
        raise PackBuildError("a units pack is built with the lens packs and the core statistics it binds")
    if kinds != {"core"} and lens is None:
        raise PackBuildError("lens and units packs need the model's fitted lens")
    identity, spec = inputs["runtimeIdentity"], browser.spec
    if (spec.n_layers, spec.d_model) != (len(identity["layerMap"]), identity["hiddenSize"]):
        raise PackBuildError("the loaded model does not have the runtime identity's shape")
    if output.exists():
        raise PackBuildError(f"{output} exists")
    partial = output.with_name(f"{output.name}.partial-{uuid.uuid4().hex}")
    try:
        record: dict[str, Any] = {
            "format": FORMAT, "model_id": inputs["modelId"], "runtime_identity_sha256": inputs["runtimeIdentitySha256"],
            "packs": sorted(kinds),
        }
        binding: dict[str, Any] = {}
        recomputed = None
        if "core" in kinds:
            say("core: the neutral pass")
            core = partial / "core"
            core.mkdir(parents=True)
            neutral = neutral_pass(browser, inputs["neutral"]["rows"])
            binding["neutral"] = write_core_statistics(core, neutral, inputs)
        elif core_pack is not None:
            say("units: the published core pack's neutral pass, again")
            neutral = neutral_pass(browser, inputs["neutral"]["rows"])
            binding["neutral"], recomputed = published_neutral(core_pack, neutral, inputs)
        if lens is not None and kinds != {"core"}:
            record["lens_bundle_sha256"] = lens.sha256
            embed = spec.embed_weight.float().to(device)
            unembed = spec.unembed_weight.float().to(device)
            keep = token_mask(browser.tokenizer, len(embed), lens.counts, lens.counted["min_count"]).to(device)
            embeddings = EmbeddingStats.build(embed, keep=keep, scale=spec.embed_scale)
            for family, kind in FAMILY_KIND.items():
                if kind not in kinds:
                    continue
                pack = partial / kind / "packs" / kind
                pack.mkdir(parents=True)
                binding[f"{family.lower()}_lens_identity"] = write_lens_pack(
                    pack, family, lens, inputs, embed, unembed, keep[: len(unembed)] if family == "R" else keep, say,
                )
                if family == "R":
                    write_browser_vocabulary(pack, browser, words)
                else:
                    binding["embedding_statistics_sha256"] = write_embedding_statistics(pack, browser, embeddings, lens, inputs)
                (pack / ATTRIBUTION).write_text(corpus_attribution(), encoding="utf-8")
            lens.lenses.clear_caches()
        if "units" in kinds:
            pack = partial / "units" / "packs" / "units"
            pack.mkdir(parents=True)
            write_units_pack(
                pack, browser, shipped_matrices(partial, spec.n_layers, device), embeddings, neutral, binding, inputs, say, recomputed,
            )
            (pack / ATTRIBUTION).write_text(corpus_attribution(), encoding="utf-8")
        write_json(partial / "build.json", {**record, "binding": binding})
        partial.rename(output)
        return record
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("model", type=Path, help="the converted model's directory")
    parser.add_argument("--inputs", required=True, type=Path, help="hosted-pack-inputs.mjs's record for it")
    parser.add_argument("--lens", type=Path, help="fit_lens.py's output directory (not needed for core alone)")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--kinds", default=None, help=f"{','.join(KINDS)}; without core when --core-pack is given")
    parser.add_argument("--core-pack", type=Path, help="a published core pack the units bind in place of a new one")
    parser.add_argument("--device", default="cpu", help="where lens and unit arithmetic runs")
    parser.add_argument("--model-code", help="MODULE or MODULE:FUNCTION that registers the architecture with transformers")
    args = parser.parse_args(argv)
    inputs = load_inputs(args.inputs)
    record = build(
        load_browser_model(args.model, model_code=args.model_code), inputs, None if args.lens is None else load_lens(args.lens, inputs),
        args.output, args.kinds.split(",") if args.kinds else [k for k in KINDS if k != "core" or args.core_pack is None],
        device=args.device, core_pack=args.core_pack,
        say=lambda message: print(message, file=sys.stderr, flush=True),
    )
    print(json.dumps(record, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
