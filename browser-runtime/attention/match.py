"""What the neurons of a layer's own queries and keys fire on: `$ATTENTION_HOME/packs/<model>/match-<layer>.safetensors`.

A channel of such a layer's keys and queries is a neuron without any fit: the words before are put into the layer's memory
under their keys, and a word asks for them with its query, channel by channel. This measures, over the text the fitted ones
are measured on (`fit.py`), how hard each channel goes on either pole (the mean of its sixteen strongest firings) and on
which words: `q.*` where it asks, `k.*` where it is found. A value is told against what each channel of its head would have
if all were alike (queries and keys have the length one).

Where the model has a map of its own between the two (`q B k`), in any of its layers, a channel of the queries and one of
the keys are a neuron each. Then either has words at its other end by itself, the ones the map makes the most of for it:
`q.ends` are found where `B k` is largest in that channel, `k.ends` ask where `q B` is.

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
mapped = {l for l in range(L) if f"blocks.{l}.attn.q_map" in shapes}
linear = {l for l in range(L) if f"blocks.{l}.attn.beta" in shapes}
layers = sorted(mapped | linear)
if not layers:
    say(args.model, "has no queries and keys of its own")
    raise SystemExit
size = {(s, l): shapes[f"blocks.{l}.attn.{s}"] for l in layers for s in "qk"}
say(args.model, f"{len(layers)} layers, {len(mapped)} with a map between queries and keys")
maps = {}
for l in mapped:
    heads, dk = size["q", l]
    B = torch.from_numpy(np.asarray(model.head_weights(l, list(range(heads)))["qk_map"])).view(heads, dk, dk)
    maps[l] = B.to(DEV).float()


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
    for s in ("q", "k", "q_map") if l in mapped else ("q", "k"):
        hooks.read(f"blocks.{l}.attn.{s}", tag=f"{s}{l}")
best = {}
length = {}


def keep(name, l, x):
    """The strongest of `x [n, channels]` on either pole, over all that came before."""
    n, C = x.shape
    much, where = best.get((name, l)) or (
        torch.full((TOP, 2 * C), -1e9, device=DEV),
        torch.full((TOP, 2 * C), -1, device=DEV),
    )
    v, i = torch.cat([x, -x], 1).topk(min(TOP, n), 0)
    m, j = torch.cat([much, v]).topk(TOP, 0)
    best[name, l] = (m, torch.cat([where, i + a * T]).gather(0, j))


for a in range(0, D, 4):
    got = model.forward(ids[a : a + 4].tolist(), hooks=hooks, return_logits=False).reads
    for l in layers:
        read = {}
        for s in "qk":
            heads, dk = size[s, l]
            by = 1 if l not in linear else dk if s == "q" else dk**0.5
            x = torch.from_numpy(np.asarray(got[f"{s}{l}"])).view(-1, T, heads, dk).to(DEV).float() * by
            if a == 0:
                length[s, l] = float(x[:, 1:].square().mean(-1).sqrt().mean())
            x[:, 0] = 0
            read[s] = x
            keep(f"{s}.fires", l, x.flatten(2).flatten(0, 1))
        if l in mapped:
            (heads, dk), key_heads = size["q", l], size["k", l][0]
            each, B = heads // key_heads, maps[l]
            keep("q.ends", l, torch.einsum("hij,nthj->nthi", B, read["k"].repeat_interleave(each, 2)).flatten(2).flatten(0, 1))
            asks = torch.from_numpy(np.asarray(got[f"q_map{l}"])).view(-1, T, heads, dk).to(DEV).float()
            asks[:, 0] = 0
            if a == 0:
                own = torch.einsum("hij,nthi->nthj", B, read["q"] / (dk if l in linear else 1))
                assert (own - asks).norm() < 1e-3 * asks.norm(), f"layer {l}: the map is not the one the model used"
            # (Several heads can read the same keys: a key is asked for by whichever asks the most.)
            groups = asks.view(-1, T, key_heads, each, dk)
            most = groups.gather(3, groups.abs().argmax(3, keepdim=True))[:, :, :, 0]
            keep("k.ends", l, most.flatten(2).flatten(0, 1))
    if a % 200 == 0:
        say(a, "documents")
say("the lengths that should be one:", {f"{s}{l}": round(v, 4) for (s, l), v in list(length.items())[:8]})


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


(models.HOME / "packs" / args.model).mkdir(parents=True, exist_ok=True)
for l in layers:
    tensors = {}
    for s in "qk":
        for list_, share in (("fires", "focus"), ("ends", "aim")) if l in mapped else (("fires", "focus"),):
            much, where = (x.T.cpu().numpy() for x in best[f"{s}.{list_}", l])
            words, held = named(where, much)
            tensors[f"{s}.{list_}"] = torch.from_numpy(words)
            tensors[f"{s}.{share}"] = torch.from_numpy((held * 255).round().astype(np.uint8))
            if list_ == "fires":
                tensors[f"{s}.top"] = torch.from_numpy(np.maximum(0, much[:, :16]).mean(1)).half()
    save_file(
        {k: v.contiguous() for k, v in tensors.items()},
        str(models.HOME / "packs" / args.model / f"match-{l:02d}.safetensors"),
    )
    say(
        f"L{l}: strongest",
        {s: [round(float(x.float().median()), 2) for x in tensors[f"{s}.top"].chunk(2)] for s in "qk"},
    )
if not (models.HOME / "packs" / args.model / "fit.json").exists():
    note = {"model": args.model, "documents": D, "tokens": T, "layers": {}}
    (models.HOME / "packs" / args.model / "fit.json").write_text(json.dumps(note))
say("done")
