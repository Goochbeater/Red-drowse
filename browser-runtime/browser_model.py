"""The weights the browser runs, as a plain fp32 Transformers model.

The lenses and the pack statistics are taken on the browser's own weights.  A ``safetensors-f16``
model's directory is Hugging Face's layout and loads as it is; a ``mlc-q4f32_1`` one is
dequantized (``mlc_q4_torch``).  Either way the model keeps Transformers' own layers in fp32:
what is measured is the weights, not the browser kernels' arithmetic.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import torch
from mlc_q4_torch import build_transformers_model
from relp.adapters import from_module
from relp.spec import StackSpec


@dataclass(frozen=True, eq=False)
class BrowserModel:
    """A loaded model, its tokenizer, and core's description of its layers."""

    model: torch.nn.Module
    tokenizer: Any
    spec: StackSpec

    @property
    def device(self) -> torch.device:
        return next(self.model.parameters()).device


def load_browser_model(directory: Path, device: str = "cpu") -> BrowserModel:
    from transformers import AutoModelForCausalLM, AutoTokenizer

    if (directory / "mlc-chat-config.json").is_file():
        model = build_transformers_model(directory, device, kernels=False)
    else:
        model = AutoModelForCausalLM.from_pretrained(
            directory, dtype=torch.float32, attn_implementation="eager",
        ).to(device)
    model.eval().requires_grad_(False)
    return BrowserModel(model, AutoTokenizer.from_pretrained(directory), from_module(model))
