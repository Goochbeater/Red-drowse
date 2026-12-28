#!/usr/bin/env python3
"""Fit one hosted model's R and S lenses, and count its corpus's tokens.

    fit_lens.py MODEL_DIR --inputs INPUTS.json --output LENS_DIR --device cuda [--model-code MODULE[:FUNCTION]]

Core's estimator (``rslens.fit_rs_lenses``, RelP rules) over the pinned corpus
(``release-corpus/native-lens-corpus.json``), on the weights the browser runs in fp32.
``LENS_DIR`` gets the raw bundle, ``lens.safetensors`` (``stdlogits.lens.v1``: both lenses at
every layer, the Hessians and covariances the readout law needs), and ``token-counts.*``, how
often the corpus holds each token, which decides the tokens an S read ranks.
``build_hosted_packs.py`` turns them into packs.

This is a GPU job of minutes to hours, never part of the hosted app.  The accumulators stay in
main memory: fourteen ``[layers, d, d]`` fp32 stacks, 13 GB for a 4B model.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
import sys
from collections.abc import Iterable, Iterator
from pathlib import Path
from typing import Any

import torch
from browser_model import load_browser_model
from build_hosted_packs import LENS_CORPUS, load_inputs, tokenizer_fingerprint, write_json
from rslens import LensBundleMeta, fit_rs_lenses, save_rs_lenses
from safetensors.torch import save_file

SKIP_FIRST = 16
#: A token is kept at this rate or more: 5 occurrences in neuron-lens's 88M-token corpora.
MIN_COUNT, COUNT_BASIS = 5, 87_884_610
#: Below this many tokens the mask would drop most of the vocabulary.
MIN_COUNT_TOKENS = 1_000_000


def corpus_documents(record: dict[str, Any]) -> Iterator[str]:
    """The pinned corpus's non-empty documents in order, as its spec cuts them."""
    from datasets import load_dataset

    options = dict(option.split("=") for option in record["corpusSpec"].split(";")[1:])
    if options.keys() != {"preprocess", "doc_chars"} or options["preprocess"] != "1":
        raise ValueError(f"unsupported corpus spec {record['corpusSpec']}")
    dataset = record["dataset"]
    for row in load_dataset(
        dataset["repository"], dataset["config"], revision=dataset["revision"], split="train", streaming=True,
    ):
        text = row["text"].strip()[: int(options["doc_chars"])]
        if text:
            yield text


def lens_documents(tokenizer: Any, documents: Iterable[str], count: int, length: int) -> list[list[int]]:
    """The first ``count`` documents long enough to read past the skipped positions, cut to
    ``length`` tokens, with the special tokens the model expects in text."""
    ids = (tokenizer(text)["input_ids"][:length] for text in documents)
    rows = list(itertools.islice((row for row in ids if len(row) >= SKIP_FIRST + 2), count))
    if len(rows) < count:
        raise ValueError(f"the corpus gave {len(rows)} usable documents, not {count}")
    return rows


def count_tokens(tokenizer: Any, documents: Iterable[str], batch: int = 256) -> tuple[torch.Tensor, int]:
    """``([vocabulary] int64 counts, documents)``, each document tokenized whole without special
    tokens."""
    counts = torch.zeros(len(tokenizer), dtype=torch.int64)
    total = 0
    documents = iter(documents)
    while chunk := list(itertools.islice(documents, batch)):
        ids = tokenizer(chunk, add_special_tokens=False)["input_ids"]
        counts += torch.bincount(torch.tensor(list(itertools.chain.from_iterable(ids))), minlength=len(counts))
        total += len(chunk)
    return counts, total


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("model", type=Path, help="the converted model's directory")
    parser.add_argument("--inputs", required=True, type=Path, help="hosted-pack-inputs.mjs's record for it")
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--device", default="cuda")
    parser.add_argument("--model-code", help="MODULE or MODULE:FUNCTION that registers the architecture with transformers")
    parser.add_argument("--documents", type=int, default=64)
    parser.add_argument("--sequence-length", type=int, default=128)
    parser.add_argument("--count-documents", type=int, default=32768)
    args = parser.parse_args(argv)
    if args.output.exists():
        parser.error(f"{args.output} exists")
    inputs = load_inputs(args.inputs)
    record = json.loads(LENS_CORPUS.read_text(encoding="utf-8"))
    browser = load_browser_model(args.model, args.device, args.model_code)
    args.output.mkdir(parents=True)

    counts, documents = count_tokens(browser.tokenizer, itertools.islice(corpus_documents(record), args.count_documents))
    tokens = int(counts.sum())
    if tokens < MIN_COUNT_TOKENS:
        raise SystemExit(f"{tokens:,} tokens are too few to count by; pass more --count-documents")
    save_file({"counts": counts}, args.output / "token-counts.safetensors")
    write_json(args.output / "token-counts.json", {
        "format": "drowse-token-counts-v1", "corpus": record["corpusSpec"], "documents": documents, "tokens": tokens,
        "min_count": max(1, math.ceil(MIN_COUNT * tokens / COUNT_BASIS - 1e-9)),
        "tokenizer_fingerprint": tokenizer_fingerprint(browser.tokenizer),
    })
    print(f"counted {tokens:,} tokens of {documents:,} documents", file=sys.stderr, flush=True)

    rows = lens_documents(browser.tokenizer, corpus_documents(record), args.documents, args.sequence_length)
    # The whole-model R lens: its target is the last block's output, which the final norm reads.
    lenses = fit_rs_lenses(
        browser.spec, [torch.tensor(row, device=args.device) for row in rows],
        rules="relp", skip_first=SKIP_FIRST, doc_weighting="positions", penultimate_r=False,
    )
    identity = inputs["runtimeIdentity"]
    save_rs_lenses(args.output / "lens.safetensors", lenses, LensBundleMeta(
        rules="relp", skip_first=SKIP_FIRST, doc_weighting="positions", n_docs=len(rows),
        extra={
            "corpus": {
                "spec": record["corpusSpec"], "documents": len(rows), "sequence_length": args.sequence_length,
                "sha256": hashlib.sha256(json.dumps(rows, separators=(",", ":")).encode()).hexdigest(),
            },
            "model": {
                "id": inputs["modelId"], "source": identity["sourceModel"], "revision": identity["sourceRevision"],
                "weights_sha256": identity["weightsSha256"], "tokenizer_sha256": identity["tokenizerSha256"],
            },
        },
    ))
    print(f"fitted {lenses.n_layers} layers on {len(rows)} documents: {args.output}", file=sys.stderr, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
