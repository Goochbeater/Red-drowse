"""The weights the browser runs, as a plain fp32 Transformers model.

The lenses and the pack statistics are taken on the browser's own weights.  A ``safetensors-f16``
model's directory is Hugging Face's layout and loads as it is; a ``mlc-q4f32_1`` one is
dequantized (``mlc_q4_torch``).  Either way the model keeps Transformers' own layers in fp32:
what is measured is the weights, not the browser kernels' arithmetic.  An architecture Transformers
does not ship is registered first by ``model_code``, ``MODULE`` or ``MODULE:FUNCTION``.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import torch
from convert_q4_artifacts import register_model_code
from mlc_q4_torch import SOURCE_ARCHITECTURES, build_source_model, build_transformers_model
from relp.adapters import from_module
from relp.ops import relp_norm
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

    def embedding_rows(self) -> torch.Tensor:
        """``[V, d]``, fp32: times ``spec.embed_scale``, what each token adds to the residual before
        block 0.  They are the embedding's rows, but where a norm follows it (Olmicro) every row
        goes through that norm, as in the forward."""
        rows, scale = self.spec.embed_weight.float(), self.spec.embed_scale
        norm = getattr(self.spec, "embed_norm", None)
        return rows if norm is None else relp_norm(rows * scale, norm) / scale


def load_browser_model(directory: Path, device: str = "cpu", model_code: str | None = None) -> BrowserModel:
    from transformers import AutoModelForCausalLM, AutoTokenizer

    register_model_code(model_code)
    chat = directory / "mlc-chat-config.json"
    if chat.is_file() and json.loads(chat.read_text())["model_type"] in SOURCE_ARCHITECTURES:
        model = build_source_model(directory, device)
    elif chat.is_file():
        model = build_transformers_model(directory, device, kernels=False)
    else:
        model = AutoModelForCausalLM.from_pretrained(
            directory, dtype=torch.float32, attn_implementation="eager",
        ).to(device)
    model.eval().requires_grad_(False)
    return BrowserModel(model, AutoTokenizer.from_pretrained(directory), from_module(model))
