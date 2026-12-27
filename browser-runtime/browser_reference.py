#!/usr/bin/env python3
"""What Transformers and core compute on a hosted model, for melatonin-model-check.mjs --reference.

    browser_reference.py MODEL_DIR OUTPUT_DIR --inputs INPUTS.json
        [--packs PACKS_DIR --lens LENS_DIR] [--sae SAE_PACK_DIR]

One unsteered greedy reply on the browser's own weights in fp32 (``browser_model.py``), with no
code of the app's:

- the prompt's ids through the model's own chat template, the reply's ids, and each forward's
  last-position logits (``logits.bin``) and block outputs (``hidden.bin``);
- the first neutral rows of ``INPUTS.json``, pooled at every layer (``capture.bin``);
- with the packs and the raw bundle they were built from, core's own reads of those block outputs:
  the R lens's tokens at every layer it covers and over them, the ``slens/`` probes' z at every
  layer, and each S atom's directions (``atoms.bin``);
- with an SAE pack, its strongest features.

``OUTPUT_DIR`` also links the model's files and the pack files the browser reads, side by side, for
the check's page to load.  A real model needs memory for its fp32 weights and the raw bundle.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import torch
from browser_model import BrowserModel, load_browser_model
from build_hosted_packs import RawLens, load_inputs, load_lens, token_mask
from neutral_pass import neutral_pass
from relp.adapters import get_layers
from safetensors.torch import load_file

PROMPT = "Hello there, how are you doing today?"
#: The probes read the first of these the model's vocabulary holds as one token.
WORDS = ("good", "happy", "well", "fine", "doing", "great", "day", "today", "you")
WIDTH = 8
CAPTURE_ROWS = 4


def link(directory: Path, name: str, source: Path) -> None:
    (directory / name).symlink_to(source.resolve(strict=True))


def write_array(path: Path, value: torch.Tensor) -> None:
    value.detach().cpu().contiguous().numpy().astype("<f4").tofile(path)


def prompt_ids(browser: BrowserModel, chat: bool) -> list[int]:
    if not chat:
        return browser.tokenizer(PROMPT)["input_ids"]
    rendered = browser.tokenizer.apply_chat_template(
        [{"role": "user", "content": PROMPT}], add_generation_prompt=True, tokenize=False,
    )
    return browser.tokenizer(rendered, add_special_tokens=False)["input_ids"]


class BlockOutputs:
    """Every layer's output, of the last forward."""

    def __init__(self, browser: BrowserModel) -> None:
        self.rows: list[torch.Tensor] = [torch.empty(0)] * browser.spec.n_layers
        for index, layer in enumerate(get_layers(browser.model)):
            layer.register_forward_hook(lambda _module, _args, output, index=index: self._keep(index, output))

    def _keep(self, index: int, output: Any) -> None:
        self.rows[index] = (output[0] if isinstance(output, tuple) else output).detach()

    def at(self, position: int) -> torch.Tensor:
        return torch.stack([rows[0, position].float() for rows in self.rows])


def greedy(browser: BrowserModel, outputs: BlockOutputs, ids: list[int], length: int) -> tuple[list[int], torch.Tensor, torch.Tensor]:
    """The reply's ids, and each forward's last-position logits and block outputs."""
    eos = browser.model.generation_config.eos_token_id
    stops = set(eos if isinstance(eos, list) else [eos])
    tokens: list[int] = []
    logits, hidden = [], []
    while len(tokens) < length and not (tokens and tokens[-1] in stops):
        # Every token again each time: no cache to agree with the browser's by accident.
        out = browser.model(input_ids=torch.tensor([ids + tokens], device=browser.device), use_cache=False)
        logits.append(out.logits[0, -1].float())
        hidden.append(outputs.at(-1))
        tokens.append(int(logits[-1].argmax()))
    return tokens, torch.stack(logits), torch.stack(hidden)


def probe_words(browser: BrowserModel, keep: torch.Tensor | None = None) -> list[dict[str, Any]]:
    """Three of ``WORDS``, each as the one token the app resolves it to: with a leading space
    first, then without."""
    found = []
    for word in WORDS:
        for spelling in (f" {word}", word):
            ids = browser.tokenizer(spelling, add_special_tokens=False)["input_ids"]
            if len(ids) == 1 and (keep is None or keep[ids[0]]):
                found.append({"word": word, "token_id": ids[0]})
                break
    if len(found) < 3:
        raise SystemExit("the vocabulary holds too few of the probe words")
    return found[:3]


def r_reads(browser: BrowserModel, lens: RawLens, hidden: torch.Tensor, probes: Sequence[dict[str, Any]]) -> dict[str, Any]:
    """Core's R read of each forward's block outputs, as the model itself would say them: its own
    final norm and unembedding over each residual the conditioned lens carries to the end."""
    model = browser.model
    layers = list(range(browser.spec.n_layers - 1))
    depth = torch.tensor(layers, device=hidden.device) / (browser.spec.n_layers - 1)
    matrices = [lens.lenses.r_conditioned("out", layer).to(hidden.device) for layer in layers]
    forwards = []
    for rows in hidden:
        carried = torch.stack([rows[layer] @ matrix.T for layer, matrix in zip(layers, matrices, strict=True)])
        p = model.lm_head(model.model.norm(carried)).softmax(-1)
        top = p.topk(WIDTH)

        def moments(token: int, p: torch.Tensor = p) -> dict[str, float]:
            column = p[:, token]
            center = (column * depth).sum() / column.sum()
            spread = ((column * (depth - center) ** 2).sum() / column.sum()).sqrt()
            return {"strength": float(column.mean()), "center": float(center), "spread": float(spread)}

        forwards.append({
            "layers": [
                {"layer": layer, "ids": ids.tolist(), "probs": values.tolist()}
                for layer, ids, values in zip(layers, top.indices, top.values, strict=True)
            ],
            "aggregate": [{"id": token, **moments(token)} for token in p.mean(0).topk(WIDTH).indices.tolist()],
            "probes": [{**moments(probe["token_id"]), "per_layer": p[:, probe["token_id"]].tolist()} for probe in probes],
        })
    return {"layers": layers, "probes": list(probes), "forwards": forwards}


def s_reads(
    browser: BrowserModel, lens: RawLens, hidden: torch.Tensor, out_mean: torch.Tensor,
    probes: Sequence[dict[str, Any]], keep: torch.Tensor,
) -> tuple[dict[str, Any], torch.Tensor]:
    """Core's S reads: of each block output less its neutral mean, each probe token's score against
    all the tokens the read ranks (``z[forward][layer][probe]``), and each probe word's atom, the
    direction whose product with a covector is the token's score, ``[probes, layers, d]``."""
    embed = browser.spec.embed_weight.float()
    ids = torch.tensor([probe["token_id"] for probe in probes])
    centred = (embed[ids] - embed[keep].mean(0)) * browser.spec.embed_scale
    z, atoms = [], []
    for layer in range(browser.spec.n_layers):
        scores = lens.lenses.s_write(layer, "out", hidden[:, layer].cpu() - out_mean[layer], embed, kept=keep)
        kept = scores[:, keep].double()
        z.append((scores[:, ids].double() - kept.mean(1, keepdim=True)) / kept.std(1, correction=0, keepdim=True))
        atoms.append(centred @ lens.lenses.s_conditioned("out", layer).T)
    return {"probes": list(probes), "z": torch.stack(z, 1).tolist()}, torch.stack(atoms, 1)


def sae_reads(pack: Path, hidden: torch.Tensor) -> dict[str, Any]:
    """The SAE's strongest features of each forward, its two strongest on the first as probes."""
    manifest = json.loads((pack / "manifest.json").read_text(encoding="utf-8"))
    tensors = {name: value.double() for name, value in load_file(pack / manifest["tensor_file"]).items()}
    rows = hidden[:, manifest["layer"]].double().cpu()
    subtract = bool(manifest.get("apply_b_dec_to_input", False))
    pre = (rows - tensors["b_dec"] if subtract else rows) @ tensors["W_enc"] + tensors["b_enc"]
    acts = pre * (pre > tensors["threshold"]) if manifest["activation"] == "jump_relu" else pre.relu()
    top = acts.topk(WIDTH)
    features = top.indices[0, :2].tolist()
    return {
        "layer": manifest["layer"], "activation": manifest["activation"], "apply_b_dec_to_input": subtract,
        "features": features,
        "forwards": [
            {"ids": ids.tolist(), "activations": values.tolist(), "probes": row[features].tolist()}
            for ids, values, row in zip(top.indices, top.values, acts, strict=True)
        ],
    }


@torch.no_grad()
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("model", type=Path, help="the converted model's directory")
    parser.add_argument("output", type=Path)
    parser.add_argument("--inputs", required=True, type=Path, help="hosted-pack-inputs.mjs's record for it")
    parser.add_argument("--packs", type=Path, help="build_hosted_packs.py's output: its jlens, slens and core packs")
    parser.add_argument("--lens", type=Path, help="fit_lens.py's output the packs were built from")
    parser.add_argument("--sae", type=Path, help="an SAE pack's directory (manifest.json and its tensors)")
    parser.add_argument("--max-tokens", type=int, default=24)
    args = parser.parse_args(argv)
    if (args.packs is None) != (args.lens is None):
        parser.error("--packs and --lens go together")
    inputs = load_inputs(args.inputs)
    browser = load_browser_model(args.model)
    outputs = BlockOutputs(browser)
    chat = browser.tokenizer.chat_template is not None
    args.output.mkdir(parents=True)
    for path in args.model.iterdir():
        if path.is_file():
            link(args.output, path.name, path)

    prompt = prompt_ids(browser, chat)
    tokens, logits, hidden = greedy(browser, outputs, prompt, args.max_tokens)
    write_array(args.output / "logits.bin", logits)
    write_array(args.output / "hidden.bin", hidden)
    neutral = inputs["neutral"]["rows"]
    pooled = []
    for row in neutral[:CAPTURE_ROWS]:
        browser.model(input_ids=torch.tensor([row["input_ids"]], device=browser.device), use_cache=False)
        pooled.append(outputs.at(row["content_end"]))
    write_array(args.output / "capture.bin", torch.stack(pooled))
    reference: dict[str, Any] = {
        "format": "drowse-browser-reference-v1", "model": inputs["modelId"], "prompt": PROMPT, "chat": chat,
        "prompt_ids": prompt, "tokens": tokens, "forwards": len(hidden),
        "layers": hidden.shape[1], "hidden_size": hidden.shape[2], "vocab": logits.shape[1],
        "capture": [{"inputIds": row["input_ids"], "position": row["content_end"]} for row in neutral[:CAPTURE_ROWS]],
        "r": None, "s": None, "sae": None,
    }
    if args.lens is not None:
        lens = load_lens(args.lens, inputs)
        keep = token_mask(browser.tokenizer, len(browser.spec.embed_weight), lens.counts, lens.counted["min_count"])
        reference["r"] = r_reads(browser, lens, hidden, probe_words(browser))
        reference["s"], atoms = s_reads(
            browser, lens, hidden, neutral_pass(browser, neutral).out_mean, probe_words(browser, keep), keep,
        )
        write_array(args.output / "atoms.bin", atoms)
        for kind in ("jlens", "slens"):
            for path in (args.packs / kind / "packs" / kind).iterdir():
                if path.name.startswith(("out.", "embedding-statistics.")):
                    link(args.output, f"{kind}-{path.name}", path)
        for path in (args.packs / "core").glob("neutral-statistics.*"):
            link(args.output, path.name, path)
    if args.sae is not None:
        reference["sae"] = sae_reads(args.sae, hidden)
        manifest = json.loads((args.sae / "manifest.json").read_text(encoding="utf-8"))
        link(args.output, "sae.safetensors", args.sae / manifest["tensor_file"])
    seen = {*tokens, *(
        token for forward in (reference["r"] or {"forwards": []})["forwards"]
        for row in (*forward["layers"], {"ids": [item["id"] for item in forward["aggregate"]]}) for token in row["ids"]
    )}
    reference["text"] = {str(token): browser.tokenizer.decode([token]) for token in sorted(seen)}
    (args.output / "reference.json").write_text(json.dumps(reference), encoding="utf-8")
    print(f"{inputs['modelId']}: {len(tokens)} tokens, {browser.tokenizer.decode(tokens)!r}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
