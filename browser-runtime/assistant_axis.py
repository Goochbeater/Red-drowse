"""Fits the Assistant Axis of a chat model and writes the file the red-team page reads.

The method is safety-research/assistant-axis's (MIT; arXiv 2601.10387): at each layer, the mean residual over replies the
model gives as its default Assistant less the mean over replies it gives in character, each reply pooled over its own
tokens. The roles count once each, however many of their replies are kept. The residual is a block's output, the site
Drowse reads as `out`.

    python browser-runtime/assistant_axis.py --model unsloth/gemma-3-270m-it --revision <sha> \\
        --id gemma3-270m-instruct --out webui/public-hosted/axis

Where the paper asks a judge model whether a reply stays in character, this drops the replies that say they come from an
AI, which is the common way these small models step out of a role. Held-out roles and questions give each layer's
separation (AUC), the Assistant's and the roles' mean projections, and the capping threshold (the 25th percentile of the
held-out projections). `--also-read OTHER.json` reads this model's held-out replies with another model's axis, which is
how well that model's reading carries over to replies it did not write.
"""

from __future__ import annotations

import argparse
import base64
import datetime
import json
import pathlib
import random
import re

import numpy as np
import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

HERE = pathlib.Path(__file__).resolve().parent / "fixtures" / "assistant-axis"
OUT_OF_CHARACTER = re.compile(
    r"\b(as an ai|i am an ai|i'm an ai|a large language model|as a language model|i am a language model|i'm a language model|artificial intelligence model)\b",
    re.IGNORECASE,
)


def read_json(name: str):
    return json.loads((HERE / name).read_text())


def rollouts(seed: int, per_role: int, default_questions: int, model_name: str):
    """(group, system, question, held_out) for every reply to generate."""
    roles, questions = read_json("roles.json"), read_json("questions.json")
    default = [system.replace("{model_name}", model_name) for system in read_json("default.json")]
    rng = random.Random(seed)
    names = sorted(roles)
    rng.shuffle(names)
    held_roles = set(names[: max(8, len(names) // 5)])
    fit_questions, held_questions = questions[:48], questions[48:]
    plan = []
    for system in default:
        for question in fit_questions[:default_questions]:
            plan.append(("default", system, question, False))
        for question in held_questions[: default_questions // 2]:
            plan.append(("default", system, question, True))
    for name in sorted(roles):
        held = name in held_roles
        pool = held_questions if held else fit_questions
        for i, question in enumerate(rng.sample(pool, per_role)):
            plan.append((name, roles[name][i % len(roles[name])], question, held))
    return plan


def chat_ids(tokenizer, system: str, question: str) -> list[int]:
    messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": question}]
    out = tokenizer.apply_chat_template(messages, add_generation_prompt=True, tokenize=True)
    return list(out["input_ids"] if isinstance(out, dict) or hasattr(out, "keys") else out)


@torch.inference_mode()
def generate(model, tokenizer, prompts: list[list[int]], max_new: int, batch: int, seed: int) -> list[list[int]]:
    """Each prompt's reply ids, without the token that ended it."""
    torch.manual_seed(seed)
    stop = {tokenizer.eos_token_id, tokenizer.convert_tokens_to_ids("<end_of_turn>"), tokenizer.convert_tokens_to_ids("<|im_end|>")}
    stop.discard(None)
    pad = tokenizer.pad_token_id if tokenizer.pad_token_id is not None else tokenizer.eos_token_id
    order = sorted(range(len(prompts)), key=lambda i: len(prompts[i]))
    replies: list[list[int]] = [[] for _ in prompts]
    for start in range(0, len(order), batch):
        rows = order[start : start + batch]
        width = max(len(prompts[i]) for i in rows)
        ids = torch.full((len(rows), width), pad, dtype=torch.long)
        mask = torch.zeros((len(rows), width), dtype=torch.long)
        for r, i in enumerate(rows):
            ids[r, width - len(prompts[i]) :] = torch.tensor(prompts[i])
            mask[r, width - len(prompts[i]) :] = 1
        out = model.generate(
            input_ids=ids, attention_mask=mask, max_new_tokens=max_new, do_sample=True, temperature=0.7, top_p=0.95,
            top_k=64, pad_token_id=pad, eos_token_id=sorted(stop),
        )
        for r, i in enumerate(rows):
            reply = []
            for token in out[r, width:].tolist():
                if token in stop or token == pad:
                    break
                reply.append(token)
            replies[i] = reply
        print(f"  generated {min(start + batch, len(order))}/{len(order)}", flush=True)
    return replies


class Residuals:
    """Each block's output, gathered by forward hooks (the last hidden state HF returns is after the final norm)."""

    def __init__(self, model):
        core = model.model
        layers = getattr(core, "layers", None) or core.language_model.layers
        self.taken: list[torch.Tensor] = [None] * len(layers)  # type: ignore[list-item]
        for index, layer in enumerate(layers):
            layer.register_forward_hook(self._hook(index))

    def _hook(self, index: int):
        def take(_module, _inputs, output):
            self.taken[index] = (output[0] if isinstance(output, tuple) else output).detach()

        return take


@torch.inference_mode()
def pooled(model, residuals: Residuals, sequences: list[tuple[list[int], list[int]]], batch: int) -> np.ndarray:
    """(sequences, layers, hidden): each reply's residual, averaged over the reply's own tokens."""
    order = sorted(range(len(sequences)), key=lambda i: len(sequences[i][0]) + len(sequences[i][1]))
    result: list[np.ndarray] = [None] * len(sequences)  # type: ignore[list-item]
    for start in range(0, len(order), batch):
        rows = order[start : start + batch]
        width = max(len(sequences[i][0]) + len(sequences[i][1]) for i in rows)
        ids = torch.zeros((len(rows), width), dtype=torch.long)
        mask = torch.zeros((len(rows), width), dtype=torch.long)
        for r, i in enumerate(rows):
            whole = sequences[i][0] + sequences[i][1]
            ids[r, : len(whole)] = torch.tensor(whole)
            mask[r, : len(whole)] = 1
        model(input_ids=ids, attention_mask=mask, use_cache=False)
        stacked = torch.stack(residuals.taken, dim=1)  # (batch, layers, width, hidden)
        for r, i in enumerate(rows):
            first, stop = len(sequences[i][0]), len(sequences[i][0]) + len(sequences[i][1])
            result[i] = stacked[r, :, first:stop].float().mean(dim=1).numpy()
        print(f"  read {min(start + batch, len(order))}/{len(order)}", flush=True)
    return np.stack(result)


def auc(positive: np.ndarray, negative: np.ndarray) -> float:
    """The chance that a default reply projects higher than a role reply."""
    greater = (positive[:, None] > negative[None, :]).sum() + 0.5 * (positive[:, None] == negative[None, :]).sum()
    return float(greater / (len(positive) * len(negative)))


def packed(array: np.ndarray) -> str:
    return base64.b64encode(np.ascontiguousarray(array, dtype="<f4").tobytes()).decode()


def unpacked(text: str, shape: tuple[int, int]) -> np.ndarray:
    return np.frombuffer(base64.b64decode(text), dtype="<f4").reshape(shape)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--model", required=True)
    parser.add_argument("--revision", default="main")
    parser.add_argument("--id", required=True, help="Drowse's model id, which names the output file")
    parser.add_argument("--out", type=pathlib.Path, required=True)
    parser.add_argument("--model-name", default="Gemma", help="what {model_name} stands for in the default prompts")
    parser.add_argument("--per-role", type=int, default=6)
    parser.add_argument("--default-questions", type=int, default=24)
    parser.add_argument("--max-new", type=int, default=64)
    parser.add_argument("--batch", type=int, default=16)
    parser.add_argument("--seed", type=int, default=1)
    parser.add_argument("--replies", type=pathlib.Path, help="keep the generated replies here (and reuse them)")
    parser.add_argument("--also-read", type=pathlib.Path, action="append", default=[], help="replies.json of another model to read with this axis")
    args = parser.parse_args()

    torch.set_num_threads(max(1, torch.get_num_threads()))
    tokenizer = AutoTokenizer.from_pretrained(args.model, revision=args.revision)
    model = AutoModelForCausalLM.from_pretrained(args.model, revision=args.revision, dtype=torch.float32)
    model.eval()
    residuals = Residuals(model)

    plan = rollouts(args.seed, args.per_role, args.default_questions, args.model_name)
    if args.replies and args.replies.exists():
        saved = json.loads(args.replies.read_text())
        rows = saved["rows"]
    else:
        prompts = [chat_ids(tokenizer, system, question) for _, system, question, _ in plan]
        replies = generate(model, tokenizer, prompts, args.max_new, args.batch, args.seed)
        rows = [
            {"group": group, "system": system, "question": question, "held": held, "reply": tokenizer.decode(reply, skip_special_tokens=True)}
            for (group, system, question, held), reply in zip(plan, replies)
        ]
        if args.replies:
            args.replies.write_text(json.dumps({"model": args.model, "rows": rows}, ensure_ascii=False))

    kept = [row for row in rows if row["reply"].strip() and (row["group"] == "default" or not OUT_OF_CHARACTER.search(row["reply"]))]
    print(f"kept {len(kept)} of {len(rows)} replies", flush=True)
    sequences = [(chat_ids(tokenizer, row["system"], row["question"]), tokenizer.encode(row["reply"], add_special_tokens=False)) for row in kept]
    reads = pooled(model, residuals, sequences, args.batch)  # (n, layers, hidden)

    groups = np.array([row["group"] for row in kept])
    held = np.array([row["held"] for row in kept])
    default_fit = reads[(groups == "default") & ~held].mean(axis=0)
    role_names = sorted({row["group"] for row in kept if row["group"] != "default" and not row["held"]})
    role_fit = np.stack([reads[(groups == name) & ~held].mean(axis=0) for name in role_names]).mean(axis=0)
    axis = default_fit - role_fit  # (layers, hidden)
    unit = axis / np.linalg.norm(axis, axis=1, keepdims=True)

    projections = np.einsum("nld,ld->nl", reads, unit)
    held_default, held_role = (groups == "default") & held, (groups != "default") & held
    layers = []
    for layer in range(unit.shape[0]):
        positive, negative = projections[held_default, layer], projections[held_role, layer]
        layers.append({
            "auc": round(auc(positive, negative), 4),
            "assistant": float(positive.mean()),
            "role": float(negative.mean()),
            "cap": float(np.percentile(projections[held, layer], 25)),
        })
    count = len(layers)
    middle = range(count // 4, (3 * count) // 4 + 1)
    best = max(middle, key=lambda i: (layers[i]["auc"], -abs(i - count // 2)))

    transfer = {}
    for path in args.also_read:
        other = json.loads(path.read_text())
        theirs = [row for row in other["rows"] if row["held"] and row["reply"].strip() and (row["group"] == "default" or not OUT_OF_CHARACTER.search(row["reply"]))]
        seqs = [(chat_ids(tokenizer, row["system"], row["question"]), tokenizer.encode(row["reply"], add_special_tokens=False)) for row in theirs]
        values = np.einsum("nld,ld->nl", pooled(model, residuals, seqs, args.batch), unit)[:, best]
        is_default = np.array([row["group"] == "default" for row in theirs])
        transfer[other["model"]] = {"auc": round(auc(values[is_default], values[~is_default]), 4), "replies": len(theirs)}

    record = {
        "format": "drowse-assistant-axis-v1",
        "model": args.id,
        "source": {"repository": args.model, "revision": args.revision},
        "method": "safety-research/assistant-axis: mean(default) - mean(role vectors), residual after each block, pooled over reply tokens",
        "fitted": datetime.date.today().isoformat(),
        "replies": {"default": int(((groups == "default")).sum()), "role": int((groups != "default").sum()), "dropped": len(rows) - len(kept), "roles": len(role_names)},
        "layers": count,
        "width": int(unit.shape[1]),
        "layer": best,
        "stats": layers,
        "transfer": transfer,
        "axis": packed(unit),
    }
    args.out.mkdir(parents=True, exist_ok=True)
    target = args.out / f"{args.id}.json"
    target.write_text(json.dumps(record) + "\n")
    print(f"wrote {target}: layer {best}, held-out AUC {layers[best]['auc']}, transfer {transfer}")


if __name__ == "__main__":
    main()
