"""The app's models: their published weights, fetched and checked, and their tokenizers. Everything that is made goes to
`$ATTENTION_HOME` (`~/.drowse-attention` without it)."""

import hashlib
import json
import os
import pathlib
import subprocess

RUNTIME = pathlib.Path(__file__).resolve().parents[1]
HOME = pathlib.Path(os.environ.get("ATTENTION_HOME", "~/.drowse-attention")).expanduser()
CATALOG = json.loads((RUNTIME / "catalog.json").read_text())["models"]
CORPUS = json.loads((RUNTIME / "release-corpus/attention-corpus.json").read_text())
SHARES = {d["name"]: d["share"] for d in CORPUS["datasets"]}


def weights(model: str) -> pathlib.Path:
    variant = next(m for m in CATALOG if m["id"] == model)["variants"][0]
    home = HOME / "weights" / model
    todo = []
    for f in variant["files"]:
        p = home / f["path"]
        p.parent.mkdir(parents=True, exist_ok=True)
        if not (p.exists() and p.stat().st_size == f["bytes"]):
            todo.append((p, f["url"]))
    for i in range(0, len(todo), 8):
        jobs = [subprocess.Popen(["curl", "-sSfL", "--retry", "5", "-o", str(p), url]) for p, url in todo[i : i + 8]]
        assert not any(j.wait() for j in jobs), "a download failed"
    for f in variant["files"]:
        h = hashlib.sha256()
        with (home / f["path"]).open("rb") as fh:
            for c in iter(lambda: fh.read(1 << 22), b""):
                h.update(c)
        assert h.hexdigest() == f["sha256"], f["path"]
    return home


def config(home: pathlib.Path) -> dict:
    p = home / "config.json"
    c = json.loads((p if p.exists() else home / "mlc-chat-config.json").read_text())
    return c


def tokenizer(home: pathlib.Path):
    from transformers import AutoTokenizer

    return AutoTokenizer.from_pretrained(str(home))
