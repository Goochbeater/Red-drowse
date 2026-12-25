"""Pack Daughter for its page: its weights, folded and in 16 bits, and the R lenses that read it, in one file; and in another
the directions of its attention neurons.

    python -I scripts/daughter/weights.py <daughter-eim1 folder> <rs-lenses-daughter folder> src/hosted/daughter/data

The weights are huggingface.co/Sauers/daughter-eim1 (model.safetensors, config.json); the lenses and the neurons are
huggingface.co/stdlogits/rs-lenses-daughter (daughter-eim1/r-lens/lens.pt and mid.pt, daughter-eim1/ov-basis.pt). Needs torch,
numpy and safetensors.

An attention neuron is one of the 128 directions that a head's output was taken apart into (independent components, fitted
in stdlogits/neuron-lens): with o what the head has gathered, less its mean, the neuron fires at filter . o, and what it
writes is that times the head's output matrix times its pattern. The first two are kept by rows here, as the rest is.

Every matrix is laid out by rows of 128: a scale for each row (a float32, the row's largest value over 32767), then its values
as 16-bit whole numbers. mind.ts reads them in this order. (In 12 bits, one poem in eleven came out otherwise than OpenAI's
sampler has it from the same seed; in 16, one in fifty.)
"""
import json
import sys

import numpy as np
import torch
from safetensors.torch import load_file

source, lenses, out = sys.argv[1:4]
W = {name: tensor.numpy().astype(np.float64) for name, tensor in load_file(f"{source}/model.safetensors").items()}
vocab = json.load(open(f"{source}/config.json"))["vocab"]
assert len(vocab) == 384 and vocab[:2] == ["~", "＊"]

# What a character reads as and writes as: its own row, and what its descriptor adds. The descriptors are fixed, so they are
# added here once and never sent.
embed = (W["input.word"] + W["input.meaning"] @ W["descriptors"]).T
unembed = (W["output.word"] + W["output.meaning"] @ W["descriptors"]).T
matrices = [("embed", embed), ("unembed", unembed)]
for layer in (0, 1):
    for head in (0, 1):
        matrices += [(f"{layer}.{head}.{part}", W[f"layers.{layer}.heads.{head}.{part}"]) for part in "qkvo"]
    # (A neuron's write is read a neuron at a time, so it is turned to lie along the rows.)
    matrices += [(f"{layer}.reads", W[f"layers.{layer}.first"]), (f"{layer}.writes", W[f"layers.{layer}.second"].T)]
matrices += [("copy.q", W["pointer.q"]), ("copy.k", W["pointer.k"])]
J = {at: torch.load(f"{lenses}/daughter-eim1/r-lens/{file}.pt", weights_only=True)["J"] for at, file in (("out", "lens"), ("mid", "mid"))}
matrices += [("lens.mid0", J["mid"][0].double().numpy()), ("lens.out0", J["out"][0].double().numpy()), ("lens.mid1", J["mid"][1].double().numpy())]

# How far back a head looks is a formula of the distance, which mind.ts works out. Checked here against the tables.
for at, (level, slope) in enumerate([(0, 2.5), (0, 0.7), (0.7, 0.45)]):
    table = W[f"position.{at}"]
    made = np.array([[level - slope * np.log1p(abs(t - s - 1)) if s <= t else table[t, s] for s in range(128)] for t in range(128)])
    assert np.abs(made - table).max() < 1e-5, at
bias = W["bias"][:, 0] if W["bias"].shape[0] == 384 else W["bias"][0]
assert bias.shape == (384,)

def packed(magic, loose, matrices, to):
    body, worst = magic + loose.astype("<f4").tobytes(), 0.0
    for name, matrix in matrices:
        rows, wide = matrix.shape
        assert wide == 128, name
        scale = (np.abs(matrix).max(1) / 32767).astype("<f4")
        whole = np.clip(np.rint(matrix / scale[:, None]), -32767, 32767).astype("<i2")
        worst = max(worst, float((np.abs(whole * scale[:, None] - matrix) / np.abs(matrix).max(1)[:, None]).max()))
        body += scale.tobytes() + whole.tobytes()
    open(to, "wb").write(body)
    print(f"{to}: {len(body):,} bytes, {sum(m.size for _, m in matrices):,} numbers, off by at most {worst:.1e} of a row's largest")


packed(b"DAUGHTER", bias, matrices, f"{out}/daughter.mind")

ov = torch.load(f"{lenses}/daughter-eim1/ov-basis.pt", weights_only=True)["ov"]
attended, means = [], []
for layer in (0, 1):
    for head in (0, 1):
        filters, patterns, mean = (ov[layer][part][head].double().numpy() for part in ("W", "A", "mu"))
        assert np.abs(filters @ patterns - np.eye(128)).max() < 1e-2, "the filters undo the patterns"
        attended += [(f"{layer}.{head}.filters", filters), (f"{layer}.{head}.leaves", (W[f"layers.{layer}.heads.{head}.o"] @ patterns).T)]
        # (What a neuron fires at with nothing gathered: its filter on the mean, taken off each time.)
        means.append(filters @ mean)
packed(b"ATTENDED", np.concatenate(means), attended, f"{out}/attention.mind")
