#!/usr/bin/env python3
"""The neutral pass on melatonin's native build, over the files the browser loads.

``neutral_pass.py`` runs it in PyTorch, for the families core's ``BlockSpec`` describes.  A hybrid
model (Qwen 3.5, Olmicro, Sprout) runs here instead: its layers have heads of different numbers
and sizes, and a gate on some of them.  The same statistics come out, per layer where layers
differ (``drowse-neutral-statistics-v2``), and the pass's rows, which the core pack's whitener is
fitted from (``build-hosted-whitener.mjs --neutral-statistics``).

Two things are only here:

- ``layer_<L>.attn_scale``: each pole's scale of every channel a gated layer's attention writes
  with (``neutral_pass.py``'s scale of a neuron).  Empty for a layer without a gate.
- In a model whose residual is routed (Sprout), a row is the running cell, which is what steering
  adds to.

Usage: engine_neutral_pass.py MODEL_DIR INPUTS OUTPUT_DIR
  MODEL_DIR   the converted model
  INPUTS      what webui/scripts/hosted-pack-inputs.mjs wrote for it: its identity and the
              neutral rows as the app renders them
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
from typing import Any

import numpy as np
from safetensors.numpy import save_file

CAPTURE_VERSION = 2  # build_hosted_packs.NEUTRAL_CAPTURE_VERSION
TOP_DOCUMENTS = 24
POSITIONS_FROM = 1
HEAD_SCALE_FROM = 16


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


def typical(peaks: list[np.ndarray]) -> np.ndarray:
    """The lower median of the largest ``TOP_DOCUMENTS`` peaks, one per statement, and at least 0."""
    top = np.sort(np.stack(peaks), axis=0)[-TOP_DOCUMENTS:]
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
        late = z[HEAD_SCALE_FROM:].reshape(-1, self.heads, self.head_dim).astype(np.float64)
        if len(late):
            wrote = np.sqrt(np.maximum(np.einsum("thi,hij,thj->th", late, self.gram, late), 0))
            if self.post is not None:
                proj = got["proj"][HEAD_SCALE_FROM:].astype(np.float64)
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
    parser.add_argument("inputs", type=Path)
    parser.add_argument("output", type=Path)
    options = parser.parse_args()

    import melatonin

    inputs = json.loads(options.inputs.read_text(encoding="utf-8"))
    if inputs.get("format") != "drowse-pack-inputs-v1":
        raise SystemExit(f"{options.inputs} is not hosted-pack-inputs.mjs's record")
    drawn = inputs["neutral"]["rows"]
    tensors, activations, documents = measure(
        melatonin.Model.load(str(options.model)), melatonin.HookProgram(),
        [(row["input_ids"], row["content_end"]) for row in drawn],
    )
    options.output.mkdir(parents=True)
    tensor_sha256, shapes = save(options.output / "neutral-statistics.safetensors", tensors)
    rows_sha256, _ = save(options.output / "neutral-rows.safetensors", activations)
    of = {
        "capture_sha256": digest({"capture_version": CAPTURE_VERSION, "rows": drawn}), "n_prompts": len(drawn),
        "weights_sha256": inputs["runtimeIdentity"]["weightsSha256"],
    }
    record = {
        "format": "drowse-neutral-statistics-v2",
        "runtime_identity_sha256": inputs["runtimeIdentitySha256"],
        "model_layer_count": len(activations),
        "n_documents": documents,
        "neutral": {**of, "sha256": digest(of), "rows_sha256": rows_sha256},
        "neutral_rows": {"file": "neutral-rows.safetensors", "rows": len(drawn)},
        "shapes": shapes,
        "tensor_file": "neutral-statistics.safetensors",
        "tensor_sha256": tensor_sha256,
    }
    (options.output / "neutral-statistics.json").write_text(json.dumps(record, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps({"model": inputs["modelId"], "statements": documents, "layers": len(activations), "rows_sha256": rows_sha256}))


if __name__ == "__main__":
    main()
