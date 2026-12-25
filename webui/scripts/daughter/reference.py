"""What Daughter's own code gives for a few runs of characters, for ../daughter.test.mjs to hold the page's engine to.

    python -I scripts/daughter/reference.py <daughter-eim1> <rs-lenses-daughter> scripts/daughter/reference.json

The first is Sauers/daughter-eim1 from Hugging Face, whose daughter.py this runs in double precision, and the second
stdlogits/rs-lenses-daughter, whose neurons of attention are fitted. For each run: the likeliest characters to come next and
their chances; how hard each neuron fires at the last character; the same chances with a neuron silenced there; and with
neurons tied open or shut all along. Needs torch and safetensors.
"""

import importlib.util
import json
import sys

import torch
from safetensors.torch import load_file

model, lenses, out = sys.argv[1:4]
spec = importlib.util.spec_from_file_location("daughter", f"{model}/daughter.py")
daughter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(daughter)
config = json.load(open(f"{model}/config.json"))
weights = {name: values.double() for name, values in load_file(f"{model}/model.safetensors").items()}
net = daughter.Daughter(weights, config, torch.float64)
number = {letter: n for n, letter in enumerate(config["vocab"])}
fitted = torch.load(f"{lenses}/daughter-eim1/ov-basis.pt", weights_only=True)["ov"]


def run(ids, ties=(), at_last=False):
    """The chances of what comes after `ids`, and how hard each neuron fires at the last of them. `ties` are (neuron, how far
    held back, how hard pushed), all along or at the last character alone."""
    many = len(ids)
    x = net.embed[torch.tensor([ids])]
    fired = torch.zeros(768, dtype=torch.float64)
    where = torch.zeros(many, dtype=torch.float64) if at_last else torch.ones(many, dtype=torch.float64)
    where[-1] = 1
    for layer in (0, 1):
        h, added = daughter.rms_norm(x), 0
        for head in (0, 1):
            name, first = f"layers.{layer}.heads.{head}", 256 + (layer * 2 + head) * 128
            gathered = net._scores(h, name, head).softmax(-1) @ (h @ weights[f"{name}.v"].T)
            own = (gathered[0] - fitted[layer]["mu"][head].double()) @ fitted[layer]["W"][head].double().T
            writes = (weights[f"{name}.o"] @ fitted[layer]["A"][head].double()).T
            fired[first : first + 128] = own[-1]
            given = gathered @ weights[f"{name}.o"].T
            for n, hold, push in ties:
                if first <= n < first + 128:
                    given = given + (where * (push - hold * own[:, n - first]))[None, :, None] * writes[n - first]
            added = added + given
        x = x + added
        act = (daughter.rms_norm(x) @ weights[f"layers.{layer}.first"].T).relu()
        for n, hold, push in ties:
            if n < 256 and n >> 7 == layer:
                act[0, :, n & 127] = act[0, :, n & 127] * (1 - hold * where) + push * where
        fired[layer * 128 : layer * 128 + 128] = act[0, -1]
        x = x + act @ weights[f"layers.{layer}.second"].T
    last = daughter.rms_norm(x)
    written = last @ net.unembed.T + weights["bias"][0]
    both = torch.cat([written, net._scores(last, "pointer", 2)], -1).softmax(-1)[0]
    return both[:, :384].scatter_add(1, torch.tensor([ids] * many), both[:, 384:])[-1], fired


def chances(p):
    """The likeliest two dozen, to six figures."""
    return [[int(n), float(f"{p[n]:.6g}")] for n in p.argsort(descending=True)[:24]]


out_runs = []
for text in ("~你在哪裏？\n夢裏花開了。我", "~今夜的月是誰的？\n今夜的", "~愛\n"):
    ids = [number[letter] for letter in text]
    p, fired = run(ids)
    out_runs.append({
        "text": text,
        "p": chances(p),
        "fired": [round(float(v), 3) for v in fired],
        "without": [[n, chances(run(ids, [(n, 1, 0)], at_last=True)[0])] for n in (3, 77, 130, 210, 261, 424, 568, 739)],
        "tied": [
            [[dict(n=n, hold=hold, push=push) for n, hold, push in ties], chances(run(ids, ties)[0])]
            for ties in ([(210, 0, 3.0)], [(37, 1, 0), (568, 0, 6.0)], [(265, 1, 0), (386, 0.5, 2.0), (5, 0, 1.5)])
        ],
    })
json.dump(out_runs, open(out, "w"), ensure_ascii=False, separators=(",", ":"))
