#!/usr/bin/env python3
"""One hosted model's ``mlc-q4f32_1`` artifacts, rounded to 4 bits from its source checkpoint.

melatonin reads 4-bit weights in MLC's container (``MODEL_FILE_LAYOUT`` in drowse's
``webui/src/lib/runtime/modelFiles.ts``): ``mlc-chat-config.json``, ``tensor-cache.json`` and
``params_shard_*.bin``.  A weight is ``(nibble - 7) * scale``, with one scale for every 32
neighbouring columns.  This tool writes that directory for one runtime-lock entry, from the two
snapshots ``convert_f16_artifacts.py`` takes and a file of token ids:

- ``--source``: the lock's ``sourceRepository`` at ``sourceRevision``, as ``config.json`` and
  safetensors.  An architecture transformers does not ship is registered by ``--model-code
  MODULE`` (imported) or ``MODULE:FUNCTION`` (imported and called).
- ``--tokenizer``: the snapshot that holds the tokenizer files, checked against the lock.
- ``--calibration``: an ``.npz`` whose ``ids`` are rows of ordinary text, ``[rows, tokens]``.

MLC rounds each weight to its nearest level.  Here each matrix is rounded with GPTQ (Frantar et
al., https://arxiv.org/abs/2210.17323): column by column, what a rounding changes in the matrix's
output on the calibration text is made up for by the columns still to come, and each scale is
searched for with the columns weighed the same way.  The files keep their format and size.  The
embedding is looked up, not multiplied, so its scales are searched for with equal weights.

What is not rounded: ``KEPT_MATRICES`` (a few rows each, which set how long a Gated DeltaNet
remembers) and the bilinear maps of Sprout's queries stay F16; vectors and convolutions keep the
source's own precision.  Sprout multiplies each branch by a fixed and a learned number; both are
folded into the branch's last matrix (``folded_branch_scales`` in the config).

``--held-out`` names a second ``.npz`` of text, disjoint from the calibration's: the report then
says how far the 4-bit model's next-token distributions are from the source's there.

Beside the model files it writes ``lock-entry.json``, as the f16 converter does.  Nothing is
downloaded or uploaded.  A model of 2.7 billion weights takes a 24 GB GPU.
"""

from __future__ import annotations

import argparse
import importlib
import importlib.util
import json
import shutil
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    import torch

_SPEC = importlib.util.spec_from_file_location("convert_f16_artifacts", Path(__file__).with_name("convert_f16_artifacts.py"))
assert _SPEC is not None and _SPEC.loader is not None
f16 = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(f16)
ConversionError = f16.ConversionError

WEIGHT_FORMAT = "mlc-q4f32_1"
GROUP = 32
SHARD_BYTES = 32 * 1024 * 1024

#: Matrices left in F16: a Gated DeltaNet's decay (``a_proj``) and write strength (``b_proj``).
KEPT_MATRICES = ("a_proj", "b_proj")

ROLES = {
    "mlc-chat-config.json": "configuration",
    "tensor-cache.json": "weight_manifest",
    "tokenizer.json": "tokenizer",
    "tokenizer_config.json": "tokenizer_config",
    "chat_template.jinja": "chat_template",
}


# ------------------------------------------------------------------ rounding ---


def nearest(weights: torch.Tensor, scale: torch.Tensor) -> torch.Tensor:
    """The level, -7 to 8, closest to each weight."""
    import torch

    return torch.round(weights / scale).clamp(-7, 8)


def best_scale(groups: torch.Tensor, importance: torch.Tensor) -> torch.Tensor:
    """For each row of ``groups`` ``[rows, 32]`` the F16 scale whose rounding loses least, squared
    errors weighed by ``importance`` ``[32]``.  Its sign says which end reaches level 8."""
    import torch

    importance = importance / importance.mean()
    largest = groups.gather(-1, groups.abs().argmax(-1, keepdim=True))[:, 0]
    largest = torch.where(largest == 0, torch.full_like(largest, 1e-6), largest)
    best, scale = torch.full_like(largest, float("inf")), torch.ones_like(largest)

    def offer(candidate: torch.Tensor) -> None:
        nonlocal best, scale
        lost = ((groups - nearest(groups, candidate[:, None]) * candidate[:, None]).square() * importance).sum(-1)
        better = lost < best
        best, scale = torch.where(better, lost, best), torch.where(better, candidate, scale)

    for reach in torch.linspace(6.0, 10.5, 28).tolist():
        offer(largest / reach)
        offer(-largest / reach)
    for _ in range(3):  # least squares for the levels found
        levels = nearest(groups, scale[:, None])
        size = (levels.square() * importance).sum(-1)
        fitted = (groups * levels * importance).sum(-1) / size.clamp(min=1e-30)
        offer(torch.where((size > 0) & (fitted != 0), fitted, scale))
    scale = scale.half().float()
    return torch.where(scale == 0, torch.full_like(scale, 6e-8), scale)


def round_alone(weights: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    """Levels ``[rows, cols]`` and scales ``[rows, cols / 32]`` of a matrix nothing is multiplied by."""
    import torch

    groups = weights.float().reshape(-1, GROUP)
    even = torch.ones(GROUP, device=weights.device)
    scales = torch.cat([best_scale(part, even) for part in groups.split(1 << 19)])
    levels = nearest(groups, scales[:, None]).to(torch.int8)
    return levels.view_as(weights), scales.view(weights.shape[0], -1)


def round_for(weights: torch.Tensor, gram: torch.Tensor, *, damping: float = 0.01, block: int = 128) -> tuple[torch.Tensor, torch.Tensor]:
    """GPTQ: levels and scales of a matrix that multiplies inputs with the second moments ``gram``."""
    import torch

    weights, gram, width = weights.float().clone(), gram.clone(), weights.shape[1]
    unused = gram.diagonal() == 0
    gram.diagonal()[unused] = 1
    weights[:, unused] = 0
    for _ in range(6):
        damped = gram.clone()
        damped.diagonal().add_(damping * gram.diagonal().mean())
        lower, failed = torch.linalg.cholesky_ex(damped)
        if not bool(failed.any()):
            break
        damping *= 4
    else:
        raise ConversionError("the calibration text's second moments cannot be inverted")
    del damped, gram
    upper = torch.linalg.cholesky(torch.cholesky_inverse(lower), upper=True)
    del lower
    importance = upper.diagonal().pow(-2)
    levels = torch.zeros_like(weights, dtype=torch.int8)
    scales = torch.zeros(weights.shape[0], width // GROUP, device=weights.device)
    for start in range(0, width, block):
        end = min(start + block, width)
        part, inner = weights[:, start:end].clone(), upper[start:end, start:end]
        lost = torch.zeros_like(part)
        for column in range(end - start):
            if column % GROUP == 0:
                scale = best_scale(part[:, column : column + GROUP], importance[start + column : start + column + GROUP])
                scales[:, (start + column) // GROUP] = scale
            level = nearest(part[:, column], scale)
            levels[:, start + column] = level.to(torch.int8)
            error = (part[:, column] - level * scale) / inner[column, column]
            part[:, column:] -= torch.outer(error, inner[column, column:])
            lost[:, column] = error
        if end < width:
            weights[:, end:] -= lost @ upper[start:end, end:]
    return levels, scales


def restored(levels: torch.Tensor, scales: torch.Tensor) -> torch.Tensor:
    """The weights the engine computes with."""
    return (levels.float().unflatten(-1, (-1, GROUP)) * scales[..., None]).flatten(-2)


# ------------------------------------------------------------------- the model ---


def register_model_code(model_code: str | None) -> None:
    """Imports ``MODULE``, or calls ``MODULE:FUNCTION``: the code of an architecture transformers does not ship."""
    if model_code is not None:
        module, _, function = model_code.partition(":")
        loaded = importlib.import_module(module)
        if function:
            getattr(loaded, function)()


def load_network(source: Path, model_code: str | None, device: str) -> torch.nn.Module:
    import torch
    from transformers import AutoModelForCausalLM

    register_model_code(model_code)
    network, info = AutoModelForCausalLM.from_pretrained(
        str(source), dtype=torch.float32, local_files_only=True, output_loading_info=True
    )
    if info.get("missing_keys") or info.get("mismatched_keys"):
        raise ConversionError(f"{source} leaves weights unloaded: {sorted(info['missing_keys'])[:5]}")
    return network.eval().requires_grad_(False).to(device)


def fold_branch_scales(network: torch.nn.Module) -> None:
    """Sprout adds each branch times ``sqrt(2 / layers)`` and a learned number: into its last matrix.
    The learned number then undoes the fixed one, which leaves the network's output as it was."""
    for layer in network.model.layers:
        mixer = layer.linear_attn if hasattr(layer, "linear_attn") else layer.self_attn
        for gain, scale, last in (
            (layer.attn_gain(), layer.attn_scale, mixer.o_proj),
            (layer.mlp_gain(), layer.mlp_scale, layer.mlp.down_proj),
        ):
            last.weight.mul_(gain)
            scale.mul_(1 / gain)


def rows_of(path: Path) -> torch.Tensor:
    import numpy as np
    import torch

    with np.load(path) as archive:
        ids = archive["ids"]
    if ids.ndim != 2 or not np.issubdtype(ids.dtype, np.integer):
        raise ConversionError(f"{path} has no token ids [rows, tokens]")
    return torch.from_numpy(ids.astype("int64"))


def batches(network: torch.nn.Module, ids: torch.Tensor) -> list[torch.Tensor]:
    size = 16 if network.config.hidden_size < 1000 else 8
    return [part.to(network.device) for part in ids.split(size)]


def second_moments(network: torch.nn.Module, matrices: dict[str, torch.nn.Module], ids: torch.Tensor) -> dict[str, torch.Tensor]:
    """What each of ``matrices`` is given to read on ``ids``, as the sum of its outer products."""
    grams: dict[str, torch.Tensor] = {}

    def reader(name: str):
        def read(_module: torch.nn.Module, args: tuple) -> None:
            rows = args[0].reshape(-1, args[0].shape[-1]).float()
            gram = rows.T @ rows
            grams[name] = grams[name].add_(gram) if name in grams else gram

        return read

    handles = [matrix.register_forward_pre_hook(reader(name)) for name, matrix in matrices.items()]
    try:
        for batch in batches(network, ids):
            network(input_ids=batch, use_cache=False)
    finally:
        for handle in handles:
            handle.remove()
    unread = sorted(set(matrices) - set(grams))
    if unread:
        raise ConversionError(f"the model never calls {unread[:5]}")
    return grams


def round_network(network: torch.nn.Module, calibration: torch.Tensor) -> dict[str, tuple[torch.Tensor, torch.Tensor]]:
    """Rounds the network in place, layer after layer, each on what the rounded layers before it
    give it.  Returns levels and scales by weight name; the kept matrices are cast to F16."""
    import torch

    linears = {name: module for name, module in network.named_modules() if isinstance(module, torch.nn.Linear)}
    if any(module.bias is not None for module in linears.values()):
        raise ConversionError("a linear layer has a bias, which this converter does not carry")
    out: dict[str, tuple[torch.Tensor, torch.Tensor]] = {}

    def put(name: str, module: torch.nn.Module, levels: torch.Tensor, scales: torch.Tensor) -> None:
        module.weight.copy_(restored(levels, scales))
        out[f"{name}.weight"] = levels.cpu(), scales.cpu()

    layers = network.model.layers
    widest = max(module.weight.shape[1] for module in linears.values())
    together = max(1, int(5.5e9 / (4 * widest**2)))
    for first in range(0, len(layers), together):
        chosen = {}
        for index in range(first, min(first + together, len(layers))):
            for name, module in linears.items():
                if name.startswith(f"model.layers.{index}."):
                    if name.endswith(KEPT_MATRICES):
                        module.weight.copy_(module.weight.half())
                    else:
                        chosen[name] = module
        grams = second_moments(network, chosen, calibration)
        for name, module in chosen.items():
            put(name, module, *round_for(module.weight, grams.pop(name)))
    embedding = network.get_input_embeddings()
    put("model.embed_tokens", embedding, *round_alone(embedding.weight))
    if network.get_output_embeddings().weight is not embedding.weight:
        head = {"lm_head": network.lm_head}
        put("lm_head", network.lm_head, *round_for(network.lm_head.weight, second_moments(network, head, calibration)["lm_head"]))
    return out


def distributions(network: torch.nn.Module, ids: torch.Tensor) -> list[torch.Tensor]:
    return [network(input_ids=batch, use_cache=False).logits.half().cpu() for batch in batches(network, ids)]


def distance(network: torch.nn.Module, ids: torch.Tensor, source: list[torch.Tensor]) -> dict[str, Any]:
    """Next-token distributions of the rounded network against the source's logits."""
    import torch

    divergence, same, before, after = [], [], [], []
    for batch, kept in zip(batches(network, ids), source, strict=True):
        p = kept.to(batch.device).float().log_softmax(-1)
        q = network(input_ids=batch, use_cache=False).logits.float().log_softmax(-1)
        divergence.append((p.exp() * (p - q)).sum(-1).flatten().cpu())
        same.append((p.argmax(-1) == q.argmax(-1)).float().flatten().cpu())
        following = batch[:, 1:, None]
        before.append(-p[:, :-1].gather(-1, following).flatten().cpu())
        after.append(-q[:, :-1].gather(-1, following).flatten().cpu())
    kl = torch.cat(divergence)
    return {
        "tokens": int(ids.numel()),
        "meanKl": float(kl.mean()),
        "medianKl": float(kl.median()),
        "top1Agreement": float(torch.cat(same).mean()),
        "sourceLoss": float(torch.cat(before).mean()),
        "roundedLoss": float(torch.cat(after).mean()),
    }


# ------------------------------------------------------------------- the files ---


class Shards:
    """``params_shard_*.bin`` and the records ``tensor-cache.json`` keeps of them."""

    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.shards: list[dict[str, Any]] = []
        self.count = 0

    def add(self, name: str, shape: list[int], dtype: str, data: bytes, layout: str = "raw") -> None:
        if not self.shards or self.shards[-1]["nbytes"] + len(data) > SHARD_BYTES:
            path = f"params_shard_{len(self.shards)}.bin"
            self.shards.append({"dataPath": path, "format": "raw-shard", "nbytes": 0, "records": []})
        shard = self.shards[-1]
        shard["records"].append(
            {"name": name, "shape": shape, "dtype": dtype, "format": layout, "nbytes": len(data), "byteOffset": shard["nbytes"]}
        )
        shard["nbytes"] += len(data)
        self.count += 1
        with (self.directory / shard["dataPath"]).open("ab") as handle:
            handle.write(data)

    def close(self) -> None:
        document = {"metadata": {"ParamSize": self.count}, "records": self.shards}
        (self.directory / "tensor-cache.json").write_text(json.dumps(document, indent=1) + "\n", encoding="utf-8")


def packed(levels: torch.Tensor) -> bytes:
    """Eight nibbles to a little-endian word, the first column lowest."""
    import torch

    nibbles = (levels.to(torch.int64) + 7).unflatten(-1, (-1, 8))
    return (nibbles << (4 * torch.arange(8))).sum(-1).numpy().astype("<u4").tobytes()


def source_order(name: str) -> tuple[int, int, str]:
    parts = name.split(".")
    if parts[:2] == ["model", "layers"]:
        return 1, int(parts[2]), name
    return (0 if parts[1].startswith("embed") else 2), 0, name


def write_tensors(
    source: Path, output: Path, network: torch.nn.Module, rounded: dict[str, tuple[torch.Tensor, torch.Tensor]], *, folded: bool
) -> dict[str, Any]:
    """Every tensor of the source, by its own name: rounded, in F16, or as it was."""
    import torch
    from safetensors import safe_open

    where = {}
    for path in f16.source_weight_files(source):
        with safe_open(str(path), framework="pt") as handle:
            where.update(dict.fromkeys(handle.keys(), path))
    absent = sorted(set(rounded) - set(where))
    if absent:
        raise ConversionError(f"the source has no tensor {absent[0]}")
    now = network.state_dict()
    shards = Shards(output)
    kept, parameters = [], 0
    for name in sorted(where, key=source_order):
        if name.endswith(f16.DROPPED_SUFFIXES) or (folded and name.endswith((".attn_scale", ".mlp_scale"))):
            continue
        with safe_open(str(where[name]), framework="pt") as handle:
            tensor = handle.get_tensor(name)
        if not bool(torch.isfinite(tensor).all()):
            raise ConversionError(f"tensor {name} is not finite in the source")
        shape = list(tensor.shape)
        parameters += tensor.numel()
        if name in rounded:
            levels, scales = rounded[name]
            stem = name.removesuffix(".weight")
            shards.add(f"{stem}.q_weight", [shape[0], shape[1] // 8], "uint32", packed(levels))
            shards.add(f"{stem}.q_scale", [shape[0], shape[1] // GROUP], "float16", scales.half().numpy().tobytes())
        elif name.removesuffix(".weight").endswith(KEPT_MATRICES) or name.endswith(".qk_bilinear"):
            half = now[name].half().cpu()
            if not bool(torch.isfinite(half).all()):
                raise ConversionError(f"tensor {name} does not fit F16")
            kept.append(name)
            shards.add(name, shape, "float16", half.numpy().tobytes())
        elif tensor.dtype == torch.bfloat16:
            shards.add(name, shape, "float32", tensor.contiguous().view(torch.int16).numpy().tobytes(), "f32-to-bf16")
        else:
            shards.add(name, shape, "float32", tensor.float().contiguous().numpy().astype("<f4").tobytes())
    shards.close()
    return {
        "tensorCount": shards.count,
        "parameterCount": parameters,
        "roundedMatrices": len(rounded),
        "f16Tensors": len(kept),
        "weightBytes": sum(shard["nbytes"] for shard in shards.shards),
    }


def convert(
    lock: dict[str, Any],
    model_id: str,
    source: Path,
    tokenizer: Path,
    output: Path,
    *,
    calibration: Path,
    held_out: Path | None = None,
    model_code: str | None = None,
    device: str = "cuda",
) -> dict[str, Any]:
    import torch

    model = f16.lock_model(lock, model_id, WEIGHT_FORMAT)
    if output.exists() and any(output.iterdir()):
        raise ConversionError(f"{output} is not empty")
    config = f16.check_config(source / "config.json", model)
    output.mkdir(parents=True, exist_ok=True)
    try:
        for name, digest in (
            ("tokenizer.json", model["tokenizerSha256"]),
            ("tokenizer_config.json", model["tokenizerConfigSha256"]),
            ("chat_template.jinja", model.get("chatTemplateSha256")),
        ):
            if digest is not None:
                f16.copy_checked(tokenizer / name, output / name, digest, model_id)
        with torch.no_grad():
            network = load_network(source, model_code, device)
            text = rows_of(calibration)
            unseen = None if held_out is None else rows_of(held_out)
            truth = None if unseen is None else distributions(network, unseen)
            folded = config["model_type"] == "sprout"
            if folded:
                fold_branch_scales(network)
            rounded = round_network(network, text)
            report = write_tensors(source, output, network, rounded, folded=folded)
            report["calibration"] = {"rows": text.shape[0], "tokens": int(text.numel()), "sha256": f16.sha256_file(calibration)}
            if unseen is not None and truth is not None:
                report["heldOut"] = distance(network, unseen, truth)
        chat_config = {
            "version": "0.1.0",
            "model_type": model["architecture"],
            "quantization": "q4f32_1",
            "model_config": {**config, "folded_branch_scales": True} if folded else config,
            "vocab_size": config["vocab_size"],
            "context_window_size": max(model["contextProfiles"]),
            "pad_token_id": config.get("pad_token_id"),
            "bos_token_id": config.get("bos_token_id"),
            "eos_token_id": config.get("eos_token_id"),
        }
        (output / "mlc-chat-config.json").write_text(json.dumps(chat_config, indent=2) + "\n", encoding="utf-8")
        files = [
            {"path": path.name, "role": ROLES.get(path.name, "weight"), "bytes": path.stat().st_size, "sha256": f16.sha256_file(path)}
            for path in sorted(output.iterdir())
        ]
        weights = f16.weights_sha256(files)
        identity = f16.model_identity(model, weights, lock.get("wireFormat", f16.WIRE_FORMAT), WEIGHT_FORMAT)
        entry = {
            "schemaVersion": f16.ENTRY_SCHEMA_VERSION,
            "id": model_id,
            "weightFormat": WEIGHT_FORMAT,
            "sourceRepository": model["sourceRepository"],
            "sourceRevision": model["sourceRevision"],
            "convertedRepository": model["convertedRepository"],
            "weightsSha256": weights,
            "tokenizerSha256": model["tokenizerSha256"],
            "tokenizerConfigSha256": model["tokenizerConfigSha256"],
            "chatTemplateSha256": model.get("chatTemplateSha256"),
            "hiddenSize": model["hiddenSize"],
            "layerMap": list(model["layerMap"]),
            "files": files,
            "modelIdentity": identity,
            "modelIdentitySha256": f16.digest_canonical(identity),
            "conversion": report,
        }
        (output / "lock-entry.json").write_text(json.dumps(entry, indent=2) + "\n", encoding="utf-8")
    except BaseException:
        shutil.rmtree(output, ignore_errors=True)
        raise
    return entry


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("model_id", help="runtime-lock model id (an mlc-q4f32_1 entry)")
    parser.add_argument("--source", type=Path, required=True, help="snapshot of sourceRepository at sourceRevision")
    parser.add_argument("--tokenizer", type=Path, required=True, help="snapshot holding the tokenizer files")
    parser.add_argument("--output", type=Path, required=True, help="empty or missing output directory")
    parser.add_argument("--calibration", type=Path, required=True, help=".npz of token ids to round with")
    parser.add_argument("--held-out", type=Path, help=".npz of other token ids to compare the result on")
    parser.add_argument("--model-code", help="MODULE or MODULE:FUNCTION that registers the architecture with transformers")
    parser.add_argument("--device", default="cuda")
    parser.add_argument(
        "--runtime-lock",
        type=Path,
        default=Path(__file__).resolve().parent / "runtime-lock.json",
        help="the runtime lock (default: browser-runtime/runtime-lock.json)",
    )
    args = parser.parse_args(argv)
    lock = json.loads(args.runtime_lock.read_text(encoding="utf-8"))
    try:
        entry = convert(
            lock, args.model_id, args.source, args.tokenizer, args.output,
            calibration=args.calibration, held_out=args.held_out, model_code=args.model_code, device=args.device,
        )
    except ConversionError as error:
        print(f"convert_q4_artifacts: {error}", file=sys.stderr)
        return 1
    report = entry["conversion"]
    print(
        f"{entry['id']}: {report['parameterCount']:,} parameters in {report['weightBytes']:,} bytes; "
        f"{report['roundedMatrices']} matrices in 4 bits, {report['f16Tensors']} tensors in F16"
    )
    print(f"  weightsSha256 {entry['weightsSha256']}")
    print(f"  modelIdentitySha256 {entry['modelIdentitySha256']}")
    if "heldOut" in report:
        check = report["heldOut"]
        print(
            f"  against the source on {check['tokens']:,} held-out tokens: KL {check['meanKl']:.4f} (median {check['medianKl']:.4f}), "
            f"same top word {check['top1Agreement']:.2%}, loss {check['sourceLoss']:.4f} -> {check['roundedLoss']:.4f}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
