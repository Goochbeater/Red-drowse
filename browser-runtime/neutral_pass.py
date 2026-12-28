#!/usr/bin/env python3
"""A model's neutral statistics, measured by melatonin on the files the browser loads.

``build_hosted_packs.py`` takes them from a drowse session, so it needs a model whose layers
drowse describes.  Olmicro and Sprout run on melatonin alone.  This makes the same pass there
and writes the same ``core/`` directory, which ``build-hosted-whitener.mjs
--neutral-statistics`` reads:

- the 96 neutral statements, each after the baseline prompt it answers, as drowse draws them
  for a model without a chat template (``drowse.fit.capture``);
- ``neutral-rows.safetensors``: what every block gives at a statement's last word;
- ``neutral-statistics.*``: the means of those rows and of what each MLP reads, and per neuron
  and per head the mean and the typical firing (``drowse.units.stats``: a unit's largest firing
  in each statement, then the median of the 24 largest).

A model whose residual is routed (Sprout) has its running cell in the rows, which is what
steering adds to.

Usage: neutral_pass.py MODEL_DIR OUTPUT_DIR [--identity FILE] [--data DIR]
  MODEL_DIR   a converted model (its ``lock-entry.json`` names the identity it is bound to)
  --identity  the identity from ``webui/scripts/hosted-runtime-identity.mjs`` instead
  --data      drowse's ``drowse/data`` (the installed package's by default)
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from safetensors.numpy import save_file

REPO = Path(__file__).resolve().parents[1]
DATA = REPO / "node_modules/@stdlogits/drowse/drowse/data"
DIRECTIVE = "Answer in one short paragraph."  # drowse.fit.capture._LENGTH_DIRECTIVE
CAPTURE_VERSION = 2  # drowse.store.neutral.NEUTRAL_CAPTURE_VERSION
TOP_DOCS = 24
POSITIONS_FROM = 1
HEAD_POSITIONS_FROM = 16


def digest(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def save(path: Path, tensors: dict[str, np.ndarray]) -> tuple[str, dict[str, list[int]]]:
    """fp32 tensors of rank 1 or 2, a deeper one stored by rows; the file's digest and the shapes."""
    if not all(np.isfinite(value).all() for value in tensors.values()):
        raise RuntimeError(f"{path.name}: a value is not finite")
    flat = {
        name: np.ascontiguousarray(value.reshape(-1, value.shape[-1]) if value.ndim > 2 else value, np.float32)
        for name, value in sorted(tensors.items())
    }
    save_file(flat, str(path))
    return hashlib.sha256(path.read_bytes()).hexdigest(), {name: list(value.shape) for name, value in sorted(tensors.items())}


def neutral_rows(tokenizer: Any, data: Path) -> list[tuple[list[int], int]]:
    """Each statement's tokens, and the place of its last word."""
    prompts = json.loads((data / "baseline_prompts.json").read_text(encoding="utf-8"))
    statements = json.loads((data / "neutral_statements.json").read_text(encoding="utf-8"))
    if not prompts or len(statements) % len(prompts):
        raise RuntimeError("the neutral statements do not pair with the baseline prompts")
    marks = set(tokenizer.get_added_tokens_decoder())
    rows = []
    for i, statement in enumerate(statements):
        ids = tokenizer.encode(f"{DIRECTIVE}\n{prompts[i % len(prompts)]}\n{statement}").ids
        end = len(ids) - 1
        while end > 0 and ids[end] in marks:
            end -= 1
        rows.append((ids, end))
    return rows


def typical(peaks: list[np.ndarray]) -> np.ndarray:
    """The lower median of the largest ``TOP_DOCS`` peaks, one per statement, and at least 0."""
    top = np.sort(np.stack(peaks), axis=0)[-TOP_DOCS:]
    return np.maximum(top[(len(top) - 1) // 2], 0)


def poles(x: np.ndarray) -> np.ndarray:
    return np.stack([x.max(0), -x.min(0)])


class Layer:
    """One block's sums and peaks."""

    def __init__(self, model: Any, layer: int, sites: dict[str, dict[str, Any]], norms: set[str]) -> None:
        at = f"blocks.{layer}."
        self.head_dim = model.head_weights(layer, [0])["o"].shape[1]
        self.heads = int(np.prod(sites[at + "attn.z"]["feature_dims"])) // self.head_dim
        self.gated = at + "attn.gate" in sites
        write = model.head_weights(layer, list(range(self.heads)))["o"].astype(np.float64)
        self.post = model.norm_weights(at + "attn.post_norm") if at + "attn.post_norm" in norms else None
        if self.post is not None:
            write = write * self.post["weight"]
        self.gram = write @ write.transpose(0, 2, 1)
        self.names = {"out": "resid_post", "mid": "resid_mid", "act": "mlp.act", "z": "attn.z"}
        if self.post is not None:
            self.names["proj"] = "attn.proj"
        self.names = {name: at + site for name, site in self.names.items()}
        self.rows: list[np.ndarray] = []
        self.mids: list[np.ndarray] = []
        self.act_sum: np.ndarray | float = 0.0
        self.z_sum: np.ndarray | float = 0.0
        self.act_peaks: list[np.ndarray] = []
        self.z_peaks: list[np.ndarray] = []
        self.head_peaks: list[np.ndarray] = []

    def add(self, reads: dict[str, Any], end: int) -> None:
        got = {name: np.asarray(reads[site])[0] for name, site in self.names.items()}
        self.rows.append(got["out"][end].copy())
        self.mids.append(got["mid"][end].copy())
        act, z = got["act"][POSITIONS_FROM:], got["z"].reshape(len(got["z"]), -1)
        self.act_sum = self.act_sum + act.sum(0, dtype=np.float64)
        self.act_peaks.append(poles(act))
        self.z_sum = self.z_sum + z[POSITIONS_FROM:].sum(0, dtype=np.float64)
        if self.gated:
            self.z_peaks.append(poles(z[POSITIONS_FROM:]))
        late = z[HEAD_POSITIONS_FROM:].reshape(-1, self.heads, self.head_dim).astype(np.float64)
        if len(late):
            wrote = np.sqrt(np.maximum(np.einsum("thi,hij,thj->th", late, self.gram, late), 0))
            if self.post is not None:
                proj = got["proj"][HEAD_POSITIONS_FROM:].astype(np.float64)
                wrote /= np.sqrt(np.square(proj).mean(-1, keepdims=True) + self.post["eps"])
            self.head_peaks.append(wrote.max(0))


def measure(model: Any, hooks: Any, rows: list[tuple[list[int], int]]) -> tuple[dict[str, np.ndarray], dict[str, np.ndarray], int]:
    """The statistics, the neutral rows and how many statements they come from."""
    sites, norms = {site["name"]: site for site in model.sites()}, set(model.norm_sites())
    layers = [Layer(model, layer, sites, norms) for layer in range(sum(name.endswith(".mlp.act") for name in sites))]
    for layer in layers:
        for site in layer.names.values():
            hooks.read(site)
    positions = 0
    for ids, end in rows:
        reads = model.forward(ids, hooks=hooks, return_logits=False).reads
        positions += len(ids) - POSITIONS_FROM
        for layer in layers:
            layer.add(reads, end)
    tensors = {
        "neuron_mean": np.stack([layer.act_sum / positions for layer in layers]),
        "neuron_scale": np.stack([typical(layer.act_peaks) for layer in layers]),
        "mid_mean": np.stack([np.mean(layer.mids, axis=0, dtype=np.float64) for layer in layers]),
        "out_mean": np.stack([np.mean(layer.rows, axis=0, dtype=np.float64) for layer in layers]),
    }
    for i, layer in enumerate(layers):
        tensors[f"layer_{i}.head_mean"] = (layer.z_sum / positions).reshape(layer.heads, layer.head_dim)
        tensors[f"layer_{i}.head_scale"] = typical(layer.head_peaks)
        tensors[f"layer_{i}.attn_scale"] = typical(layer.z_peaks) if layer.gated else np.zeros((2, 0))
    return tensors, {f"layer_{i}": np.stack(layer.rows) for i, layer in enumerate(layers)}, len(rows)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--identity", type=Path)
    parser.add_argument("--data", type=Path, default=DATA)
    options = parser.parse_args()

    import melatonin
    from tokenizers import Tokenizer

    if options.identity is not None:
        identity = json.loads(options.identity.read_text(encoding="utf-8"))["runtimeIdentitySha256"]
    else:
        identity = json.loads((options.model / "lock-entry.json").read_text(encoding="utf-8"))["modelIdentitySha256"]
    rows = neutral_rows(Tokenizer.from_file(str(options.model / "tokenizer.json")), options.data)
    tensors, activations, documents = measure(melatonin.Model.load(str(options.model)), melatonin.HookProgram(), rows)
    options.output.mkdir(parents=True)
    tensor_sha256, shapes = save(options.output / "neutral-statistics.safetensors", tensors)
    rows_sha256, _ = save(options.output / "neutral-rows.safetensors", activations)
    capture = digest({"capture_version": CAPTURE_VERSION, "rows": [{"input_ids": ids, "content_end": end} for ids, end in rows]})
    of = {"capture_sha256": capture, "engine": "melatonin", "model_identity_sha256": identity, "n_prompts": len(rows)}
    record = {
        "format": "drowse-neutral-statistics-v2",
        "runtime_identity_sha256": identity,
        "model_layer_count": len(activations),
        "n_documents": documents,
        "neutral": {"capture_sha256": capture, "sha256": digest(of), "n_prompts": len(rows), "rows_sha256": rows_sha256},
        "neutral_rows": {"file": "neutral-rows.safetensors", "rows": len(rows)},
        "shapes": shapes,
        "tensor_file": "neutral-statistics.safetensors",
        "tensor_sha256": tensor_sha256,
    }
    (options.output / "neutral-statistics.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"model": options.model.name, "statements": documents, "layers": len(activations), "rows_sha256": rows_sha256}))


if __name__ == "__main__":
    main()
