"""Attention neurons for a model whose attention has none of its own.

A softmax head's keys, queries and output have no preferred basis, so one is fitted, as Neuron Lens fits them
(neuron_lens/units/{ica,kq}.py, findings 35): independent component analysis of each key head's keys, each query head's
queries and each ungated head's output, apart. K neuron `j` of a key head is `w_j . (k - mu)`; with the patterns `a_j`
(the filters' inverse) the keys are `mu + sum_j a_j K_j` exactly, and so for the other two. Channels are ordered by how
well a fit on either half of the text finds each again.

What each one does is measured on the same text: the words it fires hardest on, and the words at the other end (what a
Q neuron's head then looked at, which later word drew on a K neuron, which word an OV neuron's value came from).

    python fit.py <model id> [--minutes 10] [--room 7]   ->  $ATTENTION_HOME/packs/<model id>/

It needs torch, safetensors, transformers and melatonin's Python build. `--minutes` stops after the layer it is at with
the exit code 4, and the same command goes on from there, so that a card can be shared.
"""

import argparse
import gc
import json
import math
import time
import numpy as np
import torch
from safetensors.torch import save_file
import models

T, DEV, TOP, NAMES = 256, ("cuda" if torch.cuda.is_available() else "mps"), 48, 5
CUDA = DEV == "cuda"
KEEP = torch.float16  # (Pythia's scores run to 100,000 and need all of fp32)
ap = argparse.ArgumentParser()
ap.add_argument("model")
ap.add_argument("--docs", type=int, default=models.CORPUS["minimums"]["documents"])
ap.add_argument("--ram", type=float, default=8.0)
ap.add_argument("--layers", default="")
ap.add_argument("--minutes", type=float, default=1e9)
ap.add_argument("--room", type=float, default=9.0)
args = ap.parse_args()
t0 = time.time()
say = lambda *a: print(f"[{time.time() - t0:6.0f}s]", *a, flush=True)  # noqa: E731

home = models.weights(args.model)
import melatonin  # noqa: E402

model = melatonin.Model.load(str(home))
info = dict(model.info)
cfg = models.config(home)
inner = cfg.get("text_config") or cfg.get("model_config") or cfg
inner = {**inner, **(inner.get("text_config") or {})}
tok = models.tokenizer(home)
L, hd, H, G = info["num_layers"], info["head_dim"], info["num_attention_heads"], info["num_key_value_heads"]
sites = {s["name"] for s in model.sites()}
# (Behind a map of the model's own the queries and keys are neurons already: match.py.)
soft = [l for l in range(L) if f"blocks.{l}.attn.beta" not in sites and f"blocks.{l}.attn.q_map" not in sites]
if info["model_type"] == "gpt_neox":
    KEEP = torch.float32
gated = {l for l in range(L) if f"blocks.{l}.attn.gate" in sites}
say(
    args.model,
    info["model_type"],
    f"{L} layers, {H} heads over {G} key heads of {hd}; {len(soft)} softmax layers, {len(gated)} gated",
)


def rotary(l):
    """The rotary frequencies of a layer's first coordinates, and the scale of its scores."""
    kind = info["model_type"]
    g = lambda *names, default=None: next((c[n] for c in (cfg, inner) for n in names if c.get(n) is not None), default)  # noqa: E731
    scale = hd**-0.5
    if kind in ("gpt2", "olmicro"):
        return torch.zeros(0), scale
    if kind == "gpt_neox":
        width, base, by = int(hd * g("rotary_pct")), g("rotary_emb_base", default=10000), 1
    elif kind.startswith("gemma3"):
        scale = float(g("query_pre_attn_scalar", default=256)) ** -0.5
        whole = (l + 1) % int(g("sliding_window_pattern", "_sliding_window_pattern", default=6)) == 0
        far = g("rope_scaling") or {}
        width, base, by = (
            hd,
            (g("rope_theta", default=1e6) if whole else g("rope_local_base_freq", default=1e4)),
            (float(far.get("factor", 1)) if whole else 1),
        )
    else:
        rp = g("rope_parameters") or {}
        width, base, by = (
            int(hd * (rp.get("partial_rotary_factor") or g("partial_rotary_factor", default=1.0))),
            rp.get("rope_theta") or g("rope_theta", default=1e6),
            1,
        )
    return 1 / (float(base) ** (torch.arange(0, width, 2).double() / width)) / by, scale


def turn(x, at, freq):
    """`x [..., hd]` turned as the model turns the word at `at [...]`."""
    r = 2 * len(freq)
    if not r:
        return x
    a = at.to(x.device).float()[..., None] * freq.to(x.device, torch.float32)
    c, s = a.cos(), a.sin()
    u, v = x[..., : r // 2], x[..., r // 2 : r]
    return torch.cat([u * c - v * s, v * c + u * s, x[..., r:]], -1)


# ---------------------------------------------------------------- the text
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
    order = np.random.default_rng(0).permutation(len(out))
    return torch.tensor([out[i] for i in order])


ids = texts()
D = len(ids)
parity = torch.arange(D) % 2


def capture(layers):
    got = {(s, l): torch.empty(D, T, G if s in "kv" else H, hd, dtype=KEEP) for l in layers for s in "qkvo"}
    batch = 4
    hooks = melatonin.HookProgram()
    for l in layers:
        for s, site in (
            ("q", "q"),
            ("k", "k"),
            ("v", "v"),
            ("o", "z_pre_gate" if f"blocks.{l}.attn.z_pre_gate" in sites else "z"),
        ):
            hooks.read(f"blocks.{l}.attn.{site}", tag=f"{s}{l}")
    for a in range(0, D, batch):
        out = model.forward(ids[a : a + batch].tolist(), hooks=hooks, return_logits=False)
        for (s, l), into in got.items():
            into[a : a + batch] = (
                torch.from_numpy(np.asarray(out.reads[f"{s}{l}"])).view(-1, T, into.shape[2], hd).to(KEEP)
            )
    return got


# ---------------------------------------------------------------- the fit
# (All heads of a side at once, `[heads, n, d]`: one product of three heads costs the GPU little more than one of one.)
def polar(W):
    """The turn nearest to `W`, in fp64: Newton's steps on the inverse (Higham), which on the card take a fiftieth of an SVD's
    time and end as exact; by the SVD where they don't settle."""
    if not CUDA:
        U, _, V = torch.linalg.svd(W.cpu())
        return (U @ V).to(W.device)
    X = W
    for i in range(20):
        Y, bad = torch.linalg.inv_ex(X)
        Y = Y.mT
        if bad.any():
            break
        g = (torch.linalg.matrix_norm(Y) / torch.linalg.matrix_norm(X)).sqrt()[..., None, None] if i < 5 else 1.0
        N = 0.5 * (g * X + Y / g)
        far = (N - X).abs().amax()
        X = N
        if i > 4 and far < 1e-12:
            return X
    U, _, V = torch.linalg.svd(W)
    return U @ V


def ica(Z, seed, most=200, tol=1e-4):
    """Symmetric logcosh FastICA, `[heads, n, r]`, as Neuron Lens runs it (units/ica.py): fp32 products, fp64 turns."""
    c, n, r = Z.shape
    far = Z.device if CUDA else torch.device("cpu")
    q, s = torch.linalg.qr(torch.randn(c, r, r, generator=torch.Generator().manual_seed(seed), dtype=torch.float64))
    R = (q * torch.sign(torch.diagonal(s, dim1=-2, dim2=-1))[:, None]).to(far)
    out, took = R.clone(), torch.full((c,), most)
    live = torch.arange(c, device=far)
    X = Z
    for it in range(1, most + 1):
        g = torch.tanh(X @ R.float().to(X.device).mT)
        new = polar((g.mT @ X).to(far).double() / n - (1 - g.square()).mean(1).to(far).double()[..., None] * R)
        del g
        done = (1 - (new * R).sum(-1).abs()).amax(-1) < tol
        R = new
        out[live] = R
        if done.any():
            took[live[done].cpu()] = it
            keep = ~done
            if not keep.any():
                break
            live, R = live[keep], R[keep]
            X = X[keep.to(X.device)]
    return out.cpu(), int(took.max())


def whiten(X):
    c, n, d = X.shape
    mu = X.mean(1, keepdim=True)
    C = X - mu
    P, Z = torch.eye(d, dtype=torch.float64).expand(c, d, d), C
    for i in range(2):  # (twice, since the products are in fp32)
        e, U = torch.linalg.eigh((Z.mT @ Z).cpu().double() / n)
        e, U = e.flip(-1), U.flip(-1)
        if i == 0:
            rank = max(1, int((e > 1e-4 * e[:, :1]).sum(-1).min()))
        step = U[..., :rank] / e[:, None, :rank].clamp_min(1e-30).sqrt()
        P = P @ step
        Z = C @ P.float().to(X.device)
    return mu[:, 0].cpu().double(), P, Z, rank


def fit(X, half):
    """Per head: filters `[d, d]` (rows), the mean, each channel's stability and tails, the steadiest first."""
    d = X.shape[2]
    parts = []
    for i, x in enumerate((X, X[:, half == 0], X[:, half == 1])):
        mu, P, Z, rank = whiten(x)
        R, its = ica(Z, i)
        W = R @ P.mT
        parts.append((mu, W, torch.linalg.pinv(W), rank, its, Z @ R.float().mT.to(X.device) if i == 0 else None))
        del Z
    mus, Ws, As, rank, its, Y = parts[0]
    out = []
    unit = lambda M: M / M.norm(dim=0).clamp_min(1e-30)  # noqa: E731
    skews, kurts = Y.pow(3).mean(1).cpu().double(), Y.pow(4).mean(1).cpu().double() - 3
    for h in range(len(X)):
        W, A = Ws[h], As[h]
        steady = torch.stack([(unit(A).T @ unit(p[2][h])).abs().max(1).values for p in parts[1:]]).mean(0)
        sign = torch.where(skews[h] < 0, -1.0, 1.0).double()
        order = steady.argsort(descending=True)
        W, A = (W * sign[:, None])[order], (A * sign[None])[:, order]
        if rank < d:  # the rest of the space: held constant by the model, kept so that everything still adds up
            U, _, _ = torch.linalg.svd(A, full_matrices=True)
            A = torch.cat([A, U[:, rank:] * A.norm(dim=0).median()], 1)
            W = torch.linalg.inv(A)
        pad = torch.zeros(d - rank, dtype=torch.float64)
        out.append((W, mus[h], torch.cat([steady[order], pad]), torch.cat([kurts[h][order], pad]), rank, its))
    return out


def bases(X):
    """One fit per head; the coordinates that turn with the position apart from those that don't."""
    r = 2 * len(freq) if side in "kq" else 0
    n = D * (T - 1)
    half = parity[:, None].expand(-1, T - 1).reshape(-1).to(DEV)
    out, room = [], max(1, int((args.room * 1e9 if CUDA else 1.3e9) / (n * hd * 4 * 3)))
    for h0 in range(0, X.shape[2], room):
        x = X[:, 1:, h0 : h0 + room].reshape(n, -1, hd).float().to(DEV).transpose(0, 1).contiguous()
        if 0 < r < hd:
            fs = []
            for a, b in zip(fit(x[..., :r].contiguous(), half), fit(x[..., r:].contiguous(), half)):
                W = torch.zeros(hd, hd, dtype=torch.float64)
                W[:r, :r] = a[0]
                W[r:, r:] = b[0]
                fs.append(
                    (
                        W,
                        torch.cat([a[1], b[1]]),
                        torch.cat([a[2], b[2]]),
                        torch.cat([a[3], b[3]]),
                        a[4] + b[4],
                        max(a[5], b[5]),
                    )
                )
        else:
            fs = fit(x, half)
        stds = x.std(1).cpu().double()
        stds = torch.maximum(stds, 0.01 * stds.square().mean(1, keepdim=True).sqrt()).clamp_min(1e-9)
        del x  # (a coordinate that never moves keeps a spread to be told in)
        for f, std in zip(fs, stds):
            # What ships: the filters in units of each coordinate's spread, halved in precision. The inverse is taken of those.
            w16 = (f[0] * std[None]).half().contiguous()
            W = w16.double() / std[None]
            out.append(
                {
                    "w16": w16,
                    "std": std.float(),
                    "mu": f[1].float(),
                    "W": W.float(),
                    "A": torch.linalg.inv(W).float(),
                    "steady": f[2],
                    "kurt": f[3],
                    "rank": f[4],
                    "its": f[5],
                }
            )
    return out


# ---------------------------------------------------------------- what each one does
words = [tok.convert_ids_to_tokens(i) for i in range(len(tok))]
plain = [tok.decode([i]).strip().lower() or f"#{i}" for i in range(len(tok))]
flat = ids.reshape(-1).numpy()


def named(at, much):
    """The commonest tokens at `at [n, m]`, weighed by `much`, near-identical ones as one; and how much of the weight they hold."""
    out, held = np.full((len(at), NAMES), -1, np.int32), np.zeros(len(at), np.float32)
    token = np.where(at >= 0, flat[at], -1)
    for i in range(len(at)):
        w = {}
        for t, m in zip(token[i], much[i]):
            if t >= 0 and m > 0:
                one = w.setdefault(plain[t], [0.0, {}])
                one[0] += float(m)
                one[1][t] = one[1].get(t, 0) + float(m)
        best = sorted(w.values(), key=lambda x: -x[0])[:NAMES]
        for j, (_, which) in enumerate(best):
            out[i, j] = max(which, key=which.get)
        total = sum(x[0] for x in w.values())
        held[i] = sum(x[0] for x in best) / total if total else 0
    return out, held


def strongest(X, f, live):
    """Each pole's hardest firings: which positions (into the text) and how hard."""
    n = D * T
    act = (X.reshape(n, hd).float().to(DEV) - f["mu"].to(DEV)) @ f["W"].T.to(DEV)
    act = act.view(D, T, hd)
    act[:, 0] = 0
    act = act.view(n, hd)
    hi, lo = act.topk(TOP, 0), (-act).topk(TOP, 0)
    often = torch.stack([(act > 3).float().mean(0), (act < -3).float().mean(0)])
    return (
        torch.cat([hi.indices.T, lo.indices.T]).cpu(),
        torch.cat([hi.values.T, lo.values.T]).cpu(),
        often.cpu(),
        act.view(D, T, hd),
    )


def patterns(q, k):
    """Where each head looked, `[D, H, T, T]`, in the text."""
    at = torch.arange(T)
    out = torch.empty(D, H, T, T, dtype=torch.float16)
    mask = torch.triu(torch.full((T, T), -math.inf, device=DEV), 1)
    for a in range(0, D, 50):
        Q, K = (turn(x[a : a + 50].float().to(DEV), at[None, :, None], freq).transpose(1, 2) for x in (q, k))
        out[a : a + 50] = ((Q @ K.repeat_interleave(H // G, 1).mT) * scale + mask).softmax(-1).half().cpu()
    return out


def other_end(side, h, f, where, much, got, P):
    """For every firing, the word at the other end and how much of the work went there."""
    n, m = where.shape
    unit = torch.arange(n) % hd
    sign = torch.where(torch.arange(n) < hd, 1.0, -1.0)
    end, work = torch.full((n * m,), -1), torch.zeros(n * m)
    at = torch.arange(T, device=DEV)
    step = (24000 if CUDA else 3000) * 128 // hd
    A = f["A"].to(DEV)
    U, S, W_, M_ = (
        unit.repeat_interleave(m).to(DEV),
        sign.repeat_interleave(m).to(DEV),
        where.reshape(-1).to(DEV),
        much.reshape(-1).to(DEV),
    )
    heads = [h] if side != "k" else range(h * (H // G), (h + 1) * (H // G))
    look = {r: P[:, r].float().to(DEV) for r in heads}
    whole = lambda x: turn(x.float().to(DEV), at[None], freq)  # noqa: E731
    far = {
        "q": lambda r: whole(got["k"][:, :, h * G // H]),
        "k": lambda r: whole(got["q"][:, :, r]),
        "o": lambda r: got["va"].to(DEV),
    }[side]
    for r in heads:
        other = far(r)
        for a in range(0, n * m, step):
            u, s, w0, much_ = U[a : a + step], S[a : a + step], W_[a : a + step], M_[a : a + step]
            i, j = w0 // T, w0 % T
            if side == "o":
                w = look[r][i, j] * other[i, :, u] * s[:, None]
            else:
                effect = scale * (s * much_)[:, None] * (other[i] @ turn(A[:, u].T, j, freq)[..., None])[..., 0]
                if side == "q":
                    p = look[r][i, j]
                    w = p * (effect - (p * effect).sum(1, True))
                else:
                    w = (look[r][i, :, j] * effect).masked_fill(at[None] <= j[:, None], 0)
            best = w.max(1)
            better = best.values.cpu().clamp_min(0)
            more = better > work[a : a + step]
            end[a : a + step] = torch.where(more, (i * T + best.indices).cpu(), end[a : a + step])
            work[a : a + step] = torch.maximum(better, work[a : a + step])
    return end.view(n, m), work.view(n, m)


# ---------------------------------------------------------------- all of it
out = models.HOME / "packs" / args.model
out.mkdir(parents=True, exist_ok=True)
per = D * T * hd * (4 if KEEP == torch.float32 else 2) * (2 * H + 2 * G) / 2**30
together = max(1, int(args.ram / per))
say(f"{D} documents of {T}, {per:.2f} GB a layer, {together} layers at a time")
began = time.time()
todo = [
    l
    for l in soft
    if not (out / f"layer-{l:02d}.safetensors").exists() and (not args.layers or str(l) in args.layers.split(","))
]
summary = (
    json.loads((out / "fit.json").read_text())
    if (out / "fit.json").exists()
    else {"model": args.model, "documents": D, "tokens": T, "layers": {}}
)
for g0 in range(0, len(todo), together):
    layers = todo[g0 : g0 + together]
    got_all = capture(layers)
    say("read", layers)
    for l in layers:  # the rotary tables and scales are the model's: its own turned queries and its own pattern say so
        freq, scale = rotary(l)
        hooks = melatonin.HookProgram()
        hooks.read(f"blocks.{l}.attn.pattern", tag="p")
        own = torch.from_numpy(
            np.asarray(model.forward(ids[:1].tolist(), hooks=hooks, return_logits=False).reads["p"])
        ).view(H, T, T)
        D_, D = D, 1
        mine = patterns(got_all["q", l][:1], got_all["k", l][:1])[0].float()
        D = D_
        say(f"L{l}: the pattern worked out here is within {(own - mine).abs().max():.4f} of the model's")
        assert (own - mine).abs().max() < 0.03
    for l in layers:
        t1 = time.time()
        freq, scale = rotary(l)
        got = {s: got_all.pop((s, l)) for s in "qkvo"}
        P = patterns(got["q"], got["k"])
        tensors, note = {}, {}
        for side in ("k", "q", "o"):
            if side == "o" and l in gated:
                continue
            fits = bases(got[side])
            steady = torch.cat([f["steady"] for f in fits])
            rows = []
            for h, f in enumerate(fits):
                where, much, often, act = strongest(got[side][:, :, h], f, None)
                if side == "o":
                    got["va"] = (got["v"][:, :, h * G // H].float().to(DEV) - f["mu"].to(DEV)) @ f["W"].T.to(DEV)
                end, work = other_end(side, h, f, where, much, got, P)
                rows.append(
                    (
                        *named(where.numpy(), much.numpy()),
                        *named(end.numpy(), work.numpy()),
                        much[:, :16].mean(1).numpy(),
                        often.reshape(-1).numpy(),
                    )
                )
            cat = lambda i: np.concatenate([r[i][:hd] for r in rows] + [r[i][hd:] for r in rows])  # noqa: E731  (all + poles, then all -)
            tensors |= {
                f"{side}.w": torch.cat([f["w16"] for f in fits]),
                f"{side}.std": torch.stack([f["std"] for f in fits]),
                f"{side}.mu": torch.stack([f["mu"] for f in fits]),
                f"{side}.steady": (steady * 255).round().clamp(0, 255).to(torch.uint8),
                f"{side}.tails": torch.cat([f["kurt"] for f in fits]).clamp(-10, 60000).half(),
                f"{side}.fires": torch.from_numpy(cat(0)),
                f"{side}.focus": torch.from_numpy((cat(1) * 255).round().astype(np.uint8)),
                f"{side}.ends": torch.from_numpy(cat(2)),
                f"{side}.aim": torch.from_numpy((cat(3) * 255).round().astype(np.uint8)),
                f"{side}.top": torch.from_numpy(cat(4)).half(),
                f"{side}.often": torch.from_numpy(cat(5)).half(),
            }
            note[side] = {
                "steady": round(float(steady.median()), 3),
                "past_0.7": round(float((steady > 0.7).double().mean()), 3),
                "tails": round(float(torch.cat([f["kurt"] for f in fits]).median()), 2),
                "live": int(sum(f["rank"] for f in fits)),
                "rounds": max(f["its"] for f in fits),
            }
        save_file({k: v.contiguous() for k, v in tensors.items()}, str(out / f"layer-{l:02d}.safetensors"))
        summary["layers"][str(l)] = note
        (out / "fit.json").write_text(json.dumps(summary, indent=1))
        say(f"L{l} in {time.time() - t1:.0f}s", note)
        del got, P
        gc.collect()
        (torch.cuda if CUDA else torch.mps).empty_cache()
        if (
            (models.HOME / "PAUSE").exists() or time.time() - began > args.minutes * 60
        ):  # (the card is others' too: what is left goes on at the next turn)
            if any(not (out / f"layer-{n:02d}.safetensors").exists() for n in todo):
                say("a pause")
                raise SystemExit(4)
    del got_all
    gc.collect()
say("done")
