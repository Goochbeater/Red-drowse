#!/usr/bin/env python3
"""The R and S packs of a model whose lenses Standard Logits publishes (``stdlogits/rs-lenses-*``).

    published_lens_packs.py MODEL_DIR LENS_DIR OUTPUT --revision COMMIT [--counts FILE] [--draft]

``MODEL_DIR`` is the converted model as the browser downloads it, with the ``lock-entry.json`` its
converter wrote; ``LENS_DIR`` the model's folder of the published lenses (``r-lens/{lens,mid}.pt``,
``s-lens/{out,mid}.pt``); ``--counts`` its neuron-lens catalog's ``token_counts.pt``, which the S
read's token mask keeps to.  Nothing is fitted here.  The matrices are the published ones, bound to
the converted model's identity; the R pack's vocabulary rows and the S pack's embedding statistics
are read from the converted weights, since those are what the browser reads a lens against.

A published lens is fitted on the source weights in 32 bits and read over the converted ones.

Each pack carries the credit of the corpus the lenses were fitted on, as
``release-corpus/published-lens-corpus.json`` has it approved; ``--draft`` builds packs before that
review, which the release check refuses.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import sys
import uuid
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import torch

import build_hosted_packs as packs

GROUP = 32
#: Where a published file keeps each site's matrices.
FILES = {"R": {"out": "r-lens/lens.pt", "mid": "r-lens/mid.pt"}, "S": {"out": "s-lens/out.pt", "mid": "s-lens/mid.pt"}}
MATRICES = {"R": "J", "S": "K"}
CORPUS = Path(__file__).resolve().parent / "release-corpus" / "published-lens-corpus.json"


def credit(corpus: Mapping[str, Any], repository: str, revision: str, *, draft: bool) -> str:
    """The pack's ``ATTRIBUTION.md``: whose lenses these are, and the corpus they were fitted on."""
    approval, dataset = corpus["attributionApproval"], corpus["dataset"]
    if not draft and (approval or {}).get("reviewStatus") != "approved":
        raise packs.PackBuildError("the published lenses' corpus attribution is not approved (--draft builds without it)")
    review = "(This pack is a draft: the corpus's attribution has not been reviewed.)" if draft else approval["attribution"]
    return (
        "# Corpus attribution\n\n"
        f"The lenses in this pack are Standard Logits' {repository} (revision {revision}, MIT), fitted on\n"
        "the corpus below. The pack holds fitted matrices and statistics, not corpus text.\n\n"
        f"{review}\n\n"
        f"- Dataset: {dataset['url']} (revision {dataset['revision']})\n"
        f"- License: {dataset['license']}\n"
        f"- Corpus: `{corpus['corpusSpec']}`\n"
    )


class Weights:
    """The converted model's tensors, as the engine computes with them."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.records: dict[str, tuple[Path, dict[str, Any]]] = {}
        cache = directory / "tensor-cache.json"
        if cache.is_file():
            for shard in json.loads(cache.read_text())["records"]:
                self.records.update({record["name"]: (directory / shard["dataPath"], record) for record in shard["records"]})

    def _raw(self, name: str) -> torch.Tensor:
        path, record = self.records[name]
        with path.open("rb") as handle:
            handle.seek(record["byteOffset"])
            data = bytearray(handle.read(record["nbytes"]))
        if record["format"] == "f32-to-bf16":
            return torch.frombuffer(data, dtype=torch.bfloat16).reshape(record["shape"]).float()
        kinds = {"uint32": torch.int32, "float16": torch.float16, "float32": torch.float32}
        return torch.frombuffer(data, dtype=kinds[record["dtype"]]).reshape(record["shape"])

    def matrix(self, stem: str) -> torch.Tensor:
        if not self.records:
            from safetensors import safe_open

            with safe_open(str(self.directory / "model.safetensors"), framework="pt") as handle:
                return handle.get_tensor(f"{stem}.weight").float()
        if f"{stem}.weight" in self.records:
            return self._raw(f"{stem}.weight").float()
        words, scales = self._raw(f"{stem}.q_weight").to(torch.int64) & 0xFFFFFFFF, self._raw(f"{stem}.q_scale").float()
        levels = ((words[..., None] >> (4 * torch.arange(8))) & 15).flatten(-2) - 7
        return (levels.float().unflatten(-1, (-1, GROUP)) * scales[..., None]).flatten(-2)

    def vector(self, name: str) -> torch.Tensor:
        if self.records:
            return self._raw(name).float()
        from safetensors import safe_open

        with safe_open(str(self.directory / "model.safetensors"), framework="pt") as handle:
            return handle.get_tensor(name).float()


def config_of(directory: Path) -> dict[str, Any]:
    path = directory / "mlc-chat-config.json"
    if not path.is_file():
        return json.loads((directory / "config.json").read_text())
    config = json.loads(path.read_text())
    return config.get("model_config", config)


def embedded(weights: Weights, config: Mapping[str, Any]) -> tuple[torch.Tensor, float]:
    """What each token adds to the residual before block 0, ``[V, d]``, and the scale on lookup."""
    scale = float(config.get("embed_scale") or 1.0)
    rows = weights.matrix("model.embed_tokens") * scale
    if config["model_type"] == "olmicro":
        gain = weights.vector("model.embed_norm.weight")
        rows = rows * torch.rsqrt(rows.square().mean(-1, keepdim=True) + config["embedding_norm_eps"]) * gain
    return rows, scale


def digest(path: Path) -> str:
    return packs.sha256_file(path)


def lens_pack(family: str, record: Mapping[str, Any], corpus: Mapping[str, Any], lenses: Path, root: Path) -> tuple[Path, dict[str, Any]]:
    """``<root>/<kind>/packs/<kind>/`` with every layer's matrix and the manifest that binds them."""
    from safetensors.torch import save_file

    identity, kind = record["modelIdentity"], packs.FAMILY_KIND[family]
    pack = root / kind / "packs" / kind
    pack.mkdir(parents=True)
    n, d = len(identity["layerMap"]), identity["hiddenSize"]
    sites: dict[str, Any] = {}
    provenance: Mapping[str, Any] = {}
    for site, name in FILES[family].items():
        published = torch.load(lenses / name, map_location="cpu", weights_only=True)
        provenance = published["provenance"]
        if provenance["model_id"].lower() != identity["sourceModel"].lower() or published["d_model"] != d:
            raise packs.PackBuildError(f"{name} is a lens of {provenance['model_id']}")
        dataset = corpus["dataset"]
        if provenance["dataset_id"] != f"{dataset['repository']}@{dataset['revision']}" or f";rows={provenance['rows'][0]}-{provenance['rows'][1]};" not in corpus["corpusSpec"]:
            raise packs.PackBuildError(f"{name} was fitted on {provenance['dataset_id']}, not on the corpus on record")
        layers = packs.expected_layers(family, site, n)
        matrices = published[MATRICES[family]]
        if not set(layers) <= set(matrices):
            raise packs.PackBuildError(f"{name} does not hold every layer")
        files, digests = {}, {}
        for layer in layers:
            value = matrices[layer].to(torch.float32).contiguous()
            if value.shape != (d, d) or not bool(torch.isfinite(value).all()):
                raise packs.PackBuildError(f"{name}: layer {layer} is not a finite [{d}, {d}] matrix")
            path = pack / f"{site}.layer-{layer}.safetensors"
            save_file({f"layer_{layer}": value.clone()}, str(path))
            files[str(layer)], digests[str(layer)] = path.name, digest(path)
        halves = list(provenance.get("split_half") or [])
        sites[site] = {"layers": layers, "tensor_files": files, "tensor_sha256": digests}
        # (A layer read by the identity was not fitted, so it has no difference between halves.)
        if halves:
            sites[site]["split_half"] = {str(layer): float(halves[layer]) if layer < len(halves) else 0.0 for layer in layers}
    rules = json.loads(provenance["config_json"])["rules"]
    manifest = {
        "checkpoint": False, "consumed_prefix_sha256": None, "corpus_hash_kind": "token_ids_v1", "corpus_sha256": provenance["rows_sha256"],
        "corpus_spec": corpus["corpusSpec"],
        "d_model": d, "dim_batch": None, "dtype": "float32", "estimator_policy": {
            "corpus_preprocess_version": 1, "direction": "output" if family == "R" else "input", "doc_chars": 4000, "rules": {
                "half_rule": True, "half_rule_beta": rules["half_rule"], "identity_rule": True, "include_qk_norms": False, "ln_rule": True,
            }, "skip_first_positions": provenance["skip_first"],
        },
        "format_version": 7, "kind": family, "model_fingerprint": record["modelIdentitySha256"], "model_layer_count": n,
        "model_source_fingerprint": identity["sourceRevision"], "n_prompts": provenance["n_prompts"], "raw_corpus_sha256": None,
        "raw_prompt_count": provenance["rows"][1] - provenance["rows"][0], "seq_len": provenance["t_max"], "sites": sites,
        "usable_prompt_count": provenance["n_prompts"],
    }
    packs.write_json(pack / "manifest.json", manifest)
    return pack, manifest


def vocabulary(tokenizer: Any, rows: torch.Tensor, pack: Path, d: int) -> int:
    """The R pack's curated words, each with its unembedding row of the converted weights."""
    words, taken, seen = [], [], set()
    for word in packs.lens_words():
        token = packs.single_token_id(tokenizer, word)
        if token is None or token in seen or token >= rows.shape[0]:
            continue
        seen.add(token)
        taken.append(rows[token])
        words.append({"word": word, "row": len(words), "token_id": token})
    tensor = pack / "browser-vocabulary.safetensors"
    sum_, _ = packs.save_tensors(tensor, {"unembedding": torch.stack(taken)})
    packs.write_json(pack / "browser-vocabulary.json", {
        "format": packs.VOCABULARY_FORMAT, "hidden_size": d, "tensor_file": tensor.name, "tensor_sha256": sum_, "words": words,
    })
    return len(words)


def statistics(tokenizer: Any, rows: torch.Tensor, scale: float, counts: Path | None, detail: str, record: Mapping[str, Any], pack: Path) -> int:
    """The S pack's token mask, and the mean and covariance of the rows it keeps."""
    from drowse.lens.footprint import TokenCounts, count_threshold, mask_detail, token_mask
    from drowse.lens.token_counts import tokenizer_fingerprint

    known = None
    if counts is not None:
        table = torch.load(counts, map_location="cpu", weights_only=True)["counts"].to(torch.int64)
        known = TokenCounts(table, "catalog", detail)
    keep = token_mask(tokenizer, rows.shape[0], known)
    kept = rows[keep].double()
    mean = kept.mean(0)
    kept -= mean
    covariance = kept.T @ kept / kept.shape[0]
    bits = packs.mask_words(keep)
    mask_file = pack / f"{packs.EMBEDDING_STATISTICS}.mask.u32"
    mask_file.write_bytes(bits.to(torch.int64).numpy().astype("<u4").tobytes())
    tensor = pack / f"{packs.EMBEDDING_STATISTICS}.safetensors"
    sum_, _ = packs.save_tensors(tensor, {"mean_E": mean.float(), "sigma_E": covariance.float()})
    source, text = mask_detail(known)
    seen = "tokenizer" if known is None else hashlib.sha256(known.counts.contiguous().numpy().tobytes() + f"|{known.min_count}".encode()).hexdigest()[:16]
    packs.write_json(pack / f"{packs.EMBEDDING_STATISTICS}.json", {
        "format": "drowse-s-embedding-statistics-v1", "runtime_identity_sha256": record["modelIdentitySha256"], "vocab_rows": int(keep.numel()),
        "d_emb": rows.shape[1], "embedding_scale": scale, "mask": {"source": source, "detail": text, "kept": int(keep.sum())},
        "mask_sha256": hashlib.sha256(keep.to(torch.uint8).numpy().tobytes()).hexdigest(), "mask_file": mask_file.name, "mask_words": int(bits.numel()),
        "mask_file_sha256": digest(mask_file), "mask_digest": seen, "tokenizer_fingerprint": tokenizer_fingerprint(tokenizer),
        "tokenizer_sha256": record["modelIdentity"]["tokenizerSha256"], "tensor_file": tensor.name, "tensor_sha256": sum_,
    })
    return int(keep.sum())


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("model", type=Path)
    parser.add_argument("lenses", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--counts", type=Path)
    parser.add_argument("--counts-detail", default="neuron-lens catalog counts")
    parser.add_argument("--repository", default="stdlogits/rs-lenses-olmicro")
    parser.add_argument("--revision", required=True)
    parser.add_argument("--draft", action="store_true", help="build before the corpus attribution is approved")
    parser.add_argument("--threads", type=int, default=0)
    options = parser.parse_args(argv)
    if options.threads:
        torch.set_num_threads(options.threads)
    from transformers import PreTrainedTokenizerFast

    record, corpus = json.loads((options.model / "lock-entry.json").read_text()), json.loads(CORPUS.read_text())
    notice = credit(corpus, options.repository, options.revision, draft=options.draft)
    weights, config = Weights(options.model), config_of(options.model)
    tokenizer = PreTrainedTokenizerFast(tokenizer_file=str(options.model / "tokenizer.json"))
    if options.output.exists():
        raise SystemExit(f"{options.output} exists")
    staging = options.output.with_name(f".{options.output.name}.{uuid.uuid4().hex}")
    staging.mkdir(parents=True)
    try:
        told: dict[str, Any] = {}
        for family in ("R", "S"):
            pack, manifest = lens_pack(family, record, corpus, options.lenses, staging)
            if family == "R":
                told["words"] = vocabulary(tokenizer, weights.matrix("lm_head"), pack, manifest["d_model"])
            else:
                rows, scale = embedded(weights, config)
                told["kept"] = statistics(tokenizer, rows, scale, options.counts, options.counts_detail, record, pack)
            (pack / packs.ATTRIBUTION).write_text(notice, encoding="utf-8")
        staging.rename(options.output)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    print(json.dumps({"model": record["id"], **told, "bytes": sum(path.stat().st_size for path in options.output.rglob("*") if path.is_file())}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
