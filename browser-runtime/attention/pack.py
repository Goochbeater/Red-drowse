"""Turns finished fits into the packs the site downloads: `$ATTENTION_HOME/web/<model>/packs/attention/`, one file a layer
and a record that names them.

To each output side it adds `o.a`, the filters' inverse in units of each coordinate's spread (`A[i, c] / std[i]`, in
half precision): what a channel writes is wanted of every head at once, and an inverse of each would take the page
seconds. The other sides' inverses are taken in the page, of the heads that are looked at. To every side it adds how alike
the words of each list are (`alike.py`), which tells a name from words that have nothing to do with each other.

    python pack.py <model id> ...     (numpy only)
"""

import hashlib
import json
import struct
import sys
import numpy as np
import models

KINDS = {"F16": np.float16, "F32": np.float32, "I32": np.int32, "U8": np.uint8}
NAMES = {np.dtype(v): k for k, v in KINDS.items()}
ORDER = [
    f"{s}.{n}"
    for s in "kqo"
    for n in (
        "mu",
        "std",
        "w",
        "a",
        "tails",
        "top",
        "often",
        "fires",
        "ends",
        "steady",
        "focus",
        "aim",
        "fires_alike",
        "ends_alike",
    )
]
NOTE = """# Where these come from

The keys, queries and output of a softmax attention head can be turned any way without changing what the model does, so
no direction in them is a neuron by itself. These are directions fitted to {name} afterwards, by independent component
analysis of each head's {fitted} over {documents} passages of {tokens} tokens, the way Neuron Lens fits them
(https://github.com/stdlogits/neuron-lens). Added back together they give exactly what the head computes.{own}

The files hold directions, single tokens and counts, and no passage. The passages are from:

{sources}
"""


OWN = """ The
model's outputs have neurons of their own. In its Gated DeltaNet layers so do the keys and queries: the match-* files say
which tokens those fired on in the same passages."""


WHOLE = """# Where these come from

The attention of {name} has neurons of its own: every channel of its queries, its keys and its outputs is one, and nothing
was fitted to it. The files say which tokens each neuron of the queries and keys fired on hardest in {documents} passages
of {tokens} tokens, and which tokens stood at the other end.

They hold single tokens and counts, and no passage. The passages are from:

{sources}
"""


def note(name, fit, own, whole=False):
    approval = models.CORPUS["attributionApproval"]
    sources = "\n".join(
        f"- {d['repository']} at {d['revision']} ({d['license']}): {d['url']}" for d in models.CORPUS["datasets"]
    )
    said = {"fitted": "keys and queries", "own": OWN} if own else {"fitted": "keys, queries and output", "own": ""}
    return (WHOLE if whole else NOTE).format(name=name, sources=sources, **said, **{k: fit[k] for k in ("documents", "tokens")}) + (
        f"\n{approval['attribution']}\n" if approval else ""
    )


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


def write(path, tensors):
    head, at, parts = {}, 0, []
    # (The widest kinds first, so that each tensor starts where its kind may.)
    for name in sorted(tensors, key=lambda n: (-tensors[n].dtype.itemsize, ORDER.index(n))):
        data = np.ascontiguousarray(tensors[name]).tobytes()
        head[name] = {
            "dtype": NAMES[tensors[name].dtype],
            "shape": list(tensors[name].shape),
            "data_offsets": [at, at + len(data)],
        }
        at += len(data)
        parts.append(data)
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-(8 + len(text)) % 8)
    path.write_bytes(struct.pack("<Q", len(text)) + text + b"".join(parts))


catalog = {m["id"]: m for m in models.CATALOG}
for model in sys.argv[1:]:
    fit, variant = json.loads((models.HOME / "packs" / model / "fit.json").read_text()), catalog[model]["variants"][0]
    out = models.HOME / "web" / model / "packs/attention"
    out.mkdir(parents=True, exist_ok=True)
    layers, worst, alike = {}, 0.0, np.load(models.HOME / "alike" / f"{model}.npz")
    for path in sorted((models.HOME / "packs" / model).glob("layer-*.safetensors")):
        layer, t = int(path.stem[6:]), dict(read(path))
        hd = t["k.w"].shape[1]
        if "o.w" in t:
            heads = t["o.w"].astype(np.float64).reshape(-1, hd, hd)
            a = np.linalg.inv(heads).astype(np.float16)
            worst = max(worst, float(np.abs(heads @ a.astype(np.float64) - np.eye(hd)).max()))
            t["o.a"] = a.reshape(-1, hd)
        for side in "kqo":
            if f"{side}.w" in t:
                t |= {f"{side}.{name}_alike": alike[f"{path.stem[6:]}.{side}.{name}"] for name in ("fires", "ends")}
        file = out / f"layer-{layer}.safetensors"
        write(file, t)
        layers[str(layer)] = {
            "file": file.name,
            "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
            "heads": len(t["q.w"]) // hd,
            "key_heads": len(t["k.w"]) // hd,
            "head_dim": hd,
            "sides": [s for s in "kqo" if f"{s}.w" in t],
        }
    matches = {}
    for path in sorted(
        (models.HOME / "packs" / model).glob("match-*.safetensors")
    ):  # (the neurons of queries and keys that are the model's own: match.py)
        layer, t = int(path.stem[6:]), dict(read(path))
        t |= {
            f"{side}.{name}_alike": alike[f"{path.stem[6:]}.{side}.{name}"]
            for side in "qk"
            for name in ("fires", "ends")
            if f"{side}.{name}" in t
        }
        file = out / f"match-{layer}.safetensors"
        write(file, t)
        matches[str(layer)] = {
            "file": file.name,
            "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
            "channels": len(t["q.top"]) // 2,
        }
    record = {
        "format": "drowse-attention-v1",
        "runtime_identity_sha256": variant["modelIdentitySha256"],
        "model_layer_count": len(variant["modelIdentity"]["layerMap"]),
        "d_model": variant["modelIdentity"]["hiddenSize"],
        "text": {"documents": fit["documents"], "tokens": fit["tokens"]},
        "layers": layers,
        **({"matches": matches} if matches else {}),
    }
    (out / "attention.json").write_text(json.dumps(record, indent=1, sort_keys=True) + "\n")
    (out / "ATTRIBUTION.md").write_text(note(catalog[model]["displayName"], fit, bool(matches), not layers))
    print(
        f"{model}: {len(layers)} layers fitted, {len(matches)} with neurons of their own, {sum(p.stat().st_size for p in out.iterdir()) / 1e6:.0f} MB, the halved inverses are within {worst:.1e}"
    )
