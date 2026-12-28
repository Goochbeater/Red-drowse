"""How alike the words of a neuron are: `$ATTENTION_HOME/alike/<model>.npz`, a number from 0 to 100 for each pole and each of its two
lists. It is the mean cosine between the words' own embeddings (centered on the words of all lists), told as the share of
2,000 lists of as many words, drawn at random from the same side's lists, that are less alike. A list of one word is 100.

    python alike.py <model id> ...     (the words and the embeddings only; no model is run)
"""

import json
import struct
import subprocess
import sys
import numpy as np
import models

AWAY = 8
KINDS = {"F16": np.float16, "F32": np.float32, "I32": np.int32, "U8": np.uint8}


def read(path):
    b = path.read_bytes()
    n = struct.unpack("<Q", b[:8])[0]
    return {
        k: np.frombuffer(b, KINDS[v["dtype"]], int(np.prod(v["shape"])), 8 + n + v["data_offsets"][0]).reshape(
            v["shape"]
        )
        for k, v in json.loads(b[8 : 8 + n]).items()
        if k != "__metadata__"
    }


def embeddings(model, ids):
    """The rows of the token embedding, decoded from the published four-bit weights."""
    files = next(m for m in models.CATALOG if m["id"] == model)["variants"][0]["files"]
    home = models.HOME / "embeds" / model
    home.mkdir(parents=True, exist_ok=True)

    def get(f):
        p = home / f["path"]
        p.parent.mkdir(parents=True, exist_ok=True)
        if not (p.exists() and p.stat().st_size == f["bytes"]):
            subprocess.run(["curl", "-sSfL", "--retry", "5", "-o", str(p), f["url"]], check=True)
        return p

    whole = next((f for f in files if f["path"].endswith(".safetensors")), None)
    if whole:
        part = lambda a, b: (
            subprocess.run(
                ["curl", "-sSfL", "--retry", "5", "-r", f"{a}-{b - 1}", whole["url"]], check=True, capture_output=True
            ).stdout
        )  # noqa: E731
        n = struct.unpack("<Q", part(0, 8))[0]
        head = json.loads(part(8, 8 + n))
        name = next(k for k in head if any(x in k for x in ("embed_tokens.weight", "wte.weight", "embed_in.weight")))
        r = head[name]
        a, b = r["data_offsets"]
        data = part(8 + n + a, 8 + n + b)
        print(model, name, r["dtype"], r["shape"], flush=True)
        if r["dtype"] == "BF16":
            return (np.frombuffer(data, np.uint16).astype(np.uint32) << 16).view(np.float32).reshape(r["shape"])[ids]
        return np.frombuffer(data, KINDS[r["dtype"]]).reshape(r["shape"])[ids].astype(np.float32)
    index = json.loads(get(next(f for f in files if f["path"].endswith("cache.json"))).read_text())
    found = {}
    for shard in index["records"]:
        for r in shard["records"]:
            if "embed_tokens" in r["name"] or "wte" in r["name"] or "embed_in" in r["name"]:
                found[r["name"].rsplit(".", 1)[1]] = (shard["dataPath"], r)
    print(model, {k: (v[1]["dtype"], v[1]["shape"], v[1].get("format")) for k, v in found.items()}, flush=True)

    def raw(name):
        path, r = found[name]
        p = get(next(f for f in files if f["path"].endswith(path)))
        with p.open("rb") as fh:
            fh.seek(r["byteOffset"])
            data = fh.read(r["nbytes"])
        if r["dtype"] == "bfloat16":
            return (np.frombuffer(data, np.uint16).astype(np.uint32) << 16).view(np.float32).reshape(r["shape"])
        if r["dtype"] == "float32" and len(data) == 2 * int(np.prod(r["shape"])):
            return (np.frombuffer(data, np.uint16).astype(np.uint32) << 16).view(np.float32).reshape(r["shape"])
        return np.frombuffer(
            data, {"float32": np.float32, "float16": np.float16, "uint32": np.uint32, "int32": np.uint32}[r["dtype"]]
        ).reshape(r["shape"])

    if "weight" in found:
        out = raw("weight")[ids].astype(np.float32)
    else:
        q, s = raw("q_weight")[ids], raw("q_scale")[ids].astype(np.float32)
        out = ((q[..., None] >> (4 * np.arange(8, dtype=np.uint32))) & 15).reshape(len(ids), -1).astype(np.float32) - 7
        out *= np.repeat(s, 32, axis=1)[:, : out.shape[1]]
    for f in list(home.rglob("*")):
        if f.is_file():
            f.unlink()
    return out


for model in sys.argv[1:]:
    packs = {p: read(p) for p in sorted((models.HOME / "packs" / model).glob("*-*.safetensors"))}
    ids = np.unique(
        np.concatenate(
            [t[f"{s}.{n}"].ravel() for t in packs.values() for s in "kqo" for n in ("fires", "ends") if f"{s}.{n}" in t]
        )
    )
    ids = ids[ids >= 0]
    E = embeddings(model, ids)
    E -= E.mean(0)
    E /= np.linalg.norm(E, axis=1, keepdims=True) + 1e-9
    # (The first directions of an embedding tell how common a word is, and in what script: taken out, what is left is closer to meaning.)
    E -= E.mean(0)
    V = np.linalg.eigh(E.T @ E)[1][:, -AWAY:] if AWAY else np.zeros((E.shape[1], 0), np.float32)
    E -= (E @ V) @ V.T
    E /= np.linalg.norm(E, axis=1, keepdims=True) + 1e-9
    out, rng = {}, np.random.default_rng(0)

    def score(rows):
        """The mean cosine between a list's words, `rows [n, 5]` into E with −1 where there is none."""
        there = rows >= 0
        X = np.where(there[..., None], E[np.maximum(rows, 0)], 0)
        m = there.sum(1)
        return ((X.sum(1) ** 2).sum(1) - m) / np.maximum(1, m * (m - 1)), m

    for side in "kqo":
        for name in ("fires", "ends"):
            lists = [
                (p, np.where(t[f"{side}.{name}"] >= 0, np.searchsorted(ids, np.maximum(t[f"{side}.{name}"], 0)), -1))
                for p, t in packs.items()
                if f"{side}.{name}" in t
            ]
            if not lists:
                continue
            pool = np.concatenate([r.ravel() for _, r in lists])
            pool = pool[pool >= 0]
            null = {
                m: np.sort(np.concatenate([score(rng.choice(pool, (500, m)))[0] for _ in range(4)]))
                for m in range(2, 6)
            }
            for p, r in lists:
                own, m = score(r)
                share = np.array(
                    [100 if k < 2 else 100 * np.searchsorted(null[int(k)], x) / 2000 for x, k in zip(own, m)]
                )
                share[m == 0] = 0
                out[f"{p.stem[6:]}.{side}.{name}"] = share.astype(np.uint8)
            both = np.concatenate([out[f"{p.stem[6:]}.{side}.{name}"] for p, _ in lists])
            print(
                f"  {side}.{name}: {len(both)} lists, half above {np.median(both):.0f}, {np.mean(both >= 90):.0%} at 90 or more, {np.mean(both >= 99):.0%} at 99",
                flush=True,
            )
    (models.HOME / "alike").mkdir(exist_ok=True)
    np.savez_compressed(models.HOME / "alike" / f"{model}.npz", **out)
