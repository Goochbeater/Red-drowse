"""What a Gated DeltaNet layer's own QK neurons fire on: `$ATTENTION_HOME/packs/<model>/match-<layer>.safetensors`.

A channel of such a layer's keys and queries is a neuron without any fit: the words before are put into the layer's memory
under their keys, and a word asks for them with its query, channel by channel. This measures, over the text the fitted ones
are measured on (`fit.py`), how hard each channel goes on either pole (the mean of its sixteen strongest firings) and on
which words: `q.*` where it asks, `k.*` where it is found. A value is told against what each channel of its head would have
if all were alike (queries and keys have the length one).

    python match.py <model id>
"""

import argparse
import json
import time
import numpy as np
import torch
from safetensors.torch import save_file
import models

T, TOP, NAMES, DEV = 256, 48, 5, "cuda" if torch.cuda.is_available() else "cpu"
ap = argparse.ArgumentParser()
ap.add_argument("model")
ap.add_argument("--docs", type=int, default=models.CORPUS["minimums"]["documents"])
args = ap.parse_args()
t0 = time.time()
say = lambda *a: print(f"[{time.time() - t0:6.0f}s]", *a, flush=True)  # noqa: E731
home = models.weights(args.model)
import melatonin  # noqa: E402

model = melatonin.Model.load(str(home))
tok = models.tokenizer(home)
L = dict(model.info)["num_layers"]
shapes = {s["name"]: s["feature_dims"] for s in model.sites()}
layers = [l for l in range(L) if f"blocks.{l}.attn.beta" in shapes]
if not layers:
    say(args.model, "has no Gated DeltaNet layer")
    raise SystemExit
heads, dk = shapes[f"blocks.{layers[0]}.attn.q"]
C = heads * dk
say(args.model, f"{len(layers)} layers of {heads} key heads of {dk}")


def texts():
    rows = {n: [json.loads(x) for x in open(models.HOME / f"corpus/{n}.jsonl")] for n in models.SHARES}
    for r in rows["chat"]:
        r["text"] = (
            tok.apply_chat_template(r["messages"], tokenize=False)
            if tok.chat_template
            else "\n\n".join(("User: " if m["role"] == "user" else "Assistant: ") + m["content"] for m in r["messages"])
        )
    out = []
    for n, part in models.SHARES.items():
        kept = 0
        for r in rows[n]:
            ids = tok(r["text"], add_special_tokens=not (n == "chat" and tok.chat_template))["input_ids"][:T]
            if len(ids) == T:
                out.append(ids)
                kept += 1
            if kept >= round(args.docs * part):
                break
        say(f"{n}: {kept} documents")
    return torch.tensor([out[i] for i in np.random.default_rng(0).permutation(len(out))])


ids = texts()
D = len(ids)
flat = ids.reshape(-1).numpy()
plain = [tok.decode([i]).strip().lower() or f"#{i}" for i in range(len(tok))]
hooks = melatonin.HookProgram()
for l in layers:
    for s in "qk":
        hooks.read(f"blocks.{l}.attn.{s}", tag=f"{s}{l}")
best = {
    (s, l): (torch.full((TOP, 2 * C), -1e9, device=DEV), torch.full((TOP, 2 * C), -1, device=DEV))
    for l in layers
    for s in "qk"
}
length = {}
for a in range(0, D, 4):
    got = model.forward(ids[a : a + 4].tolist(), hooks=hooks, return_logits=False).reads
    for (s, l), (much, where) in best.items():
        x = torch.from_numpy(np.asarray(got[f"{s}{l}"])).view(-1, T, C).to(DEV).float() * (dk if s == "q" else dk**0.5)
        if a == 0:
            length[s, l] = float((x[:, 1:].reshape(-1, heads, dk).square().mean(-1)).sqrt().mean())
        x[:, 0] = 0
        x = x.reshape(-1, C)
        at = torch.arange(len(x), device=DEV) + a * T
        both = torch.cat([x, -x], 1)
        v, i = both.topk(min(TOP, len(both)), 0)
        m, j = torch.cat([much, v]).topk(TOP, 0)
        best[s, l] = (m, torch.cat([where, at[i]]).gather(0, j))
    if a % 200 == 0:
        say(a, "documents")
say("the lengths that should be one:", {f"{s}{l}": round(v, 4) for (s, l), v in list(length.items())[:4]})


def named(at, much):
    """As in fit.py: the commonest tokens at `at [n, m]`, weighed by `much`, near-identical ones as one, and how much of the weight they hold."""
    out, held = np.full((len(at), NAMES), -1, np.int32), np.zeros(len(at), np.float32)
    token = np.where(at >= 0, flat[at], -1)
    for i in range(len(at)):
        w = {}
        for t, m in zip(token[i], much[i]):
            if t >= 0 and m > 0:
                one = w.setdefault(plain[t], [0.0, {}])
                one[0] += float(m)
                one[1][t] = one[1].get(t, 0) + float(m)
        first = sorted(w.values(), key=lambda x: -x[0])[:NAMES]
        for j, (_, which) in enumerate(first):
            out[i, j] = max(which, key=which.get)
        total = sum(x[0] for x in w.values())
        held[i] = sum(x[0] for x in first) / total if total else 0
    return out, held


for l in layers:
    tensors = {}
    for s in "qk":
        much, where = (x.T.cpu().numpy() for x in best[s, l])
        fires, focus = named(where, much)
        tensors |= {
            f"{s}.fires": torch.from_numpy(fires),
            f"{s}.focus": torch.from_numpy((focus * 255).round().astype(np.uint8)),
            f"{s}.top": torch.from_numpy(np.maximum(0, much[:, :16]).mean(1)).half(),
        }
    save_file(
        {k: v.contiguous() for k, v in tensors.items()},
        str(models.HOME / "packs" / args.model / f"match-{l:02d}.safetensors"),
    )
    say(
        f"L{l}: strongest q {tensors['q.top'][:C].float().median():.2f} / {tensors['q.top'][C:].float().median():.2f}, k {tensors['k.top'][:C].float().median():.2f} / {tensors['k.top'][C:].float().median():.2f}"
    )
say("done")
