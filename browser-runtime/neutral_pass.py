"""The neutral pass: what a model does on ordinary text, which every pack's statistics rest on.

The rows are the app's own (``webui/scripts/hosted-pack-inputs.mjs``): each neutral statement as
the answer to its baseline prompt, rendered and tokenized by the browser's code, with the position
of the answer's last token.  From one batched forward:

- ``rows``: each layer's residual at that position, ``[N, d]``.  Their mean is ``out_mean``, and
  the core pack's whitener is fitted from them.
- ``mid_mean``: the mean residual entering each layer's MLP, at the same position.
- For each MLP neuron, its mean activation and each pole's scale; for each head, its mean output
  and the scale of its write's norm (less the write's mean in a model whose norms remove it).

A mean counts every position but the first, the attention sink.  A scale is how hard a unit
usually fires when it does: its largest firing in each row, and the median of the
``TOP_DOCUMENTS`` largest of those.  A head's starts at position ``HEAD_SCALE_FROM``, since a head
with few keys attends sharply.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import torch
from browser_model import BrowserModel
from relp.adapters import get_layers, mlp_reads, module, parts
from relp.spec import BlockSpec
from rslens.units import head_write_subspaces

BATCH = 64
TOP_DOCUMENTS = 24
POSITIONS_FROM = 1
HEAD_SCALE_FROM = 16


@dataclass(frozen=True, eq=False)
class NeutralPass:
    """fp32 on the CPU, stacked over layers."""

    documents: int
    rows: torch.Tensor          # [L, N, d]
    mid_mean: torch.Tensor      # [L, d]
    neuron_mean: torch.Tensor   # [L, f]
    neuron_scale: torch.Tensor  # [L, 2, f]: the + pole, then the -
    head_mean: torch.Tensor     # [L, H, hd]
    head_scale: torch.Tensor    # [L, H]

    @property
    def out_mean(self) -> torch.Tensor:
        return self.rows.mean(1)


@dataclass(eq=False)
class _Batch:
    ends: torch.Tensor       # [B]: the position each row is pooled at
    counted: torch.Tensor    # [B, T]
    head_counted: torch.Tensor


class _Layer:
    """One layer's hooks, and what they collect."""

    def __init__(self, layer: torch.nn.Module, block: BlockSpec, device: torch.device) -> None:
        layout = parts(layer)
        writes = head_write_subspaces(block).to(device)
        # |W_O^h z|^2 = z^T G_h z, the output norm's gain included.
        self.gram = writes.transpose(1, 2) @ writes
        self.heads, _, self.head_dim = writes.shape
        self.post = block.post1
        self.batch: _Batch | None = None
        self.rows: list[torch.Tensor] = []
        self.mids: list[torch.Tensor] = []
        self.neuron_sum: Any = 0
        self.neuron_peaks: list[torch.Tensor] = []
        self.head_sum: Any = 0
        self.head_peaks: list[torch.Tensor] = []
        self.handles = [
            layer.register_forward_hook(self._output),
            mlp_reads(layer).register_forward_pre_hook(self._mid),
            module(layer, layout.down).register_forward_pre_hook(self._neurons),
            module(layer, layout.out).register_forward_hook(self._heads),
        ]

    def _pooled(self, x: torch.Tensor) -> torch.Tensor:
        ends = self.batch.ends
        return x[torch.arange(len(ends), device=x.device), ends].float().cpu()

    def _output(self, _module: Any, _args: Any, output: Any) -> None:
        self.rows.append(self._pooled(output[0] if isinstance(output, tuple) else output))

    def _mid(self, _module: Any, args: Any) -> None:
        self.mids.append(self._pooled(args[0]))

    def _neurons(self, _module: Any, args: Any) -> None:
        act = args[0].float()
        skipped = ~self.batch.counted[..., None]
        self.neuron_sum = self.neuron_sum + act.masked_fill(skipped, 0.0).sum((0, 1))
        self.neuron_peaks.append(torch.stack([
            act.masked_fill(skipped, -torch.inf).amax(1), act.neg().masked_fill(skipped, -torch.inf).amax(1),
        ], 1).cpu())

    def _heads(self, _module: Any, args: Any, output: torch.Tensor) -> None:
        z = args[0].float().unflatten(-1, (self.heads, self.head_dim))
        self.head_sum = self.head_sum + torch.einsum("bthi,bt->hi", z, self.batch.counted.float())
        norm = torch.einsum("bthi,hij,bthj->bth", z, self.gram, z).clamp_min(0.0).sqrt()
        if self.post is not None:
            norm = norm * torch.rsqrt(output.float().pow(2).mean(-1) + self.post.eps)[..., None]
        skipped = ~self.batch.head_counted[..., None]
        self.head_peaks.append(norm.masked_fill(skipped, -torch.inf).amax(1).cpu())


def _usual_peak(peaks: Sequence[torch.Tensor]) -> torch.Tensor:
    """The median (the lower one) over the documents where each unit fires hardest."""
    stacked = torch.cat(list(peaks))
    seen = int(torch.isfinite(stacked).flatten(1).any(1).sum())
    top = stacked.topk(min(TOP_DOCUMENTS, seen), dim=0).values
    return top.median(0).values.clamp_min(0.0)


@torch.inference_mode()
def neutral_pass(browser: BrowserModel, rows: Sequence[Mapping[str, Any]]) -> NeutralPass:
    """Run ``rows`` (``{"input_ids", "content_end"}``) and collect every layer's statistics."""
    device = browser.device
    layers = [
        _Layer(layer, block, device)
        for layer, block in zip(get_layers(browser.model), browser.spec.blocks, strict=True)
    ]
    positions = 0
    try:
        for start in range(0, len(rows), BATCH):
            chunk = rows[start:start + BATCH]
            lengths = torch.tensor([len(row["input_ids"]) for row in chunk])
            at = torch.arange(int(lengths.max()))
            real = at < lengths[:, None]
            # Padded on the right: a causal model reads nothing there before a row's own tokens.
            ids = torch.zeros(real.shape, dtype=torch.long)
            ids[real] = torch.tensor([token for row in chunk for token in row["input_ids"]])
            counted = real & (at >= POSITIONS_FROM)
            batch = _Batch(
                torch.tensor([row["content_end"] for row in chunk], device=device),
                counted.to(device), (real & (at >= HEAD_SCALE_FROM)).to(device),
            )
            for layer in layers:
                layer.batch = batch
            browser.model(input_ids=ids.to(device), attention_mask=real.long().to(device), use_cache=False)
            positions += int(counted.sum())
    finally:
        for layer in layers:
            for handle in layer.handles:
                handle.remove()
    return NeutralPass(
        documents=len(rows),
        rows=torch.stack([torch.cat(layer.rows) for layer in layers]),
        mid_mean=torch.stack([torch.cat(layer.mids).mean(0) for layer in layers]),
        neuron_mean=torch.stack([(layer.neuron_sum / positions).cpu() for layer in layers]),
        neuron_scale=torch.stack([_usual_peak(layer.neuron_peaks) for layer in layers]),
        head_mean=torch.stack([(layer.head_sum / positions).cpu() for layer in layers]),
        head_scale=torch.stack([_usual_peak(layer.head_peaks) for layer in layers]),
    )
