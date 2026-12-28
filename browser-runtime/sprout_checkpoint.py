#!/usr/bin/env python3
"""A published Sprout checkpoint as the Hugging Face folder ``convert_q4_artifacts.py`` reads.

    sprout_checkpoint.py VARIANT CHECKPOINT.pt OUTPUT_DIR

``VARIANT`` is one of ``sprout.hf.SPROUT_VARIANTS`` (``pip install sprout-lm[hf]``), such as
``stdlogits/sprout-1.1-btga-bgdn-nano``, which says how large the model is; ``CHECKPOINT.pt`` is its
file from ``stdlogits/sprout-1.1`` at the revision the runtime lock names.  Only the weights are taken
from it, in fp32.  Nothing is downloaded but the tokenizer, which is GPT-NeoX's with two tokens more.

Training multiplies the last state by 1536 over the model's width before it is read out (``mup_ratio``
in its logs), and sprout-lm's Hugging Face form leaves that out (as of 1.0.5): the smaller two lose 0.2 and 1.4
nats by it.  The factor goes into the weight of the norm before the readout, which comes to the same.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("variant")
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args(argv)

    import torch
    from safetensors.torch import save_file
    from sprout import hf
    from sprout.optim import MUP_BASE_DIM

    if args.output.exists() and any(args.output.iterdir()):
        parser.error(f"{args.output} is not empty")
    config = hf.load_sprout_config(args.variant)
    payload = torch.load(args.checkpoint, map_location="cpu", mmap=True, weights_only=True)
    state = hf.convert_state_dict(payload.get("state", payload), config)
    args.output.mkdir(parents=True, exist_ok=True)
    weights = {name: value.detach().to(torch.float32).contiguous().clone() for name, value in state.items()}
    weights["model.norm.weight"] *= MUP_BASE_DIM / config.hidden_size
    save_file(weights, str(args.output / "model.safetensors"), metadata={"format": "pt"})
    config.architectures, config.dtype = ["SproutForCausalLM"], "float32"
    config.save_pretrained(args.output)
    tokenizer = hf.build_tokenizer()
    tokenizer.init_kwargs["local_files_only"] = False  # else the file tells whether this ran offline, and its digest changes
    tokenizer.save_pretrained(args.output)
    print(f"{args.output}: {sum(value.numel() for value in weights.values()):,} parameters in {len(weights)} tensors", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
