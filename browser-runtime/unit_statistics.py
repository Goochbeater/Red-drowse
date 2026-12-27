"""What a units pack carries: the reads of a layer's units that need the whole vocabulary or the
whole layer, which a browser cannot afford to take.

A unit's vectors come from core's weight directions (``rslens.units``), and every read goes
through the matrix the readout law gives its input (``LensMatrix``): a neuron's or a head's write
is a vector, and what either one reads with is a covector.

Per layer, for each population of neurons (``writes`` at the block's output; ``fires+`` and
``fires-``, the two poles' read directions, at the MLP's input):

- ``R.<population>.rho`` (the final norm's scale of each row), ``.lse`` (each row's ``logsumexp``
  over the vocabulary; ``.lse_neg`` for the other pole of a write), and each token's ``.mean`` and
  ``.std`` across the rows;
- ``S.<population>.norm`` and ``.footprint_std`` of each row's pulled-back covector, and each
  token's ``.mean`` and ``.std`` across the rows' unit covectors (``S.fires`` pools both poles).

And ``neurons.write_norms``, each write's length in the neutral rows' whitened space;
``<family>.heads.ov.mean`` and ``.std``, each token's own-token z across the layer's heads; and
``heads.norm_derivative.<role>``, a query or key norm's mean derivative at each head.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from dataclasses import dataclass

import torch
from relp.spec import AttentionSpec, BlockSpec, NormSpec, StackSpec
from rslens.units import (
    EmbeddingStats,
    mlp_read_directions,
    mlp_write_directions,
    null_subspace,
    ov_value_read_directions,
    ov_write_directions,
    own_token_z,
    qk_key_read_directions,
    qk_query_read_directions,
)

ROW_CHUNK = 512
VOCAB_CHUNK = 8192
R_STD_FLOOR = 1e-4
S_STD_FLOOR = 1e-6
HEAD_STD_FLOOR = 1e-6
#: The share of the unembedding's right-singular directions a write is "null" in.
NULL_SHARE = 0.01

#: ``(family, site, input, layer)``: the matrix that place reads its input through, or ``None``
#: where the read is the logit lens (R at the last block's output).
LensMatrix = Callable[[str, str, str, int], torch.Tensor | None]


@dataclass(frozen=True, eq=False)
class Readout:
    """The model's own reading of a final residual."""

    unembed: torch.Tensor
    gain: torch.Tensor
    eps: float
    scale: float
    softcap: float | None

    @classmethod
    def of(cls, spec: StackSpec, device: torch.device | str) -> Readout:
        norm = spec.final_norm
        if norm.centred:
            raise ValueError("unit statistics read through an RMS final norm")
        return cls(
            spec.unembed_weight.float().to(device), norm.effective_weight(torch.float32).to(device), norm.eps,
            spec.unembed_scale, spec.final_logit_softcap,
        )

    def rho(self, x: torch.Tensor) -> torch.Tensor:
        return torch.rsqrt(x.pow(2).mean(-1) + self.eps)

    def logits(self, x: torch.Tensor) -> torch.Tensor:
        logits = (x * self.rho(x)[:, None] * self.gain) @ self.unembed.T * self.scale
        return logits if self.softcap is None else (logits / self.softcap).tanh() * self.softcap

    def null_basis(self) -> torch.Tensor:
        return null_subspace(self.unembed, self.gain, share=NULL_SHARE)


def _centred(embeddings: EmbeddingStats, ids: torch.Tensor) -> torch.Tensor:
    return embeddings.weight[ids].float() * embeddings.scale - embeddings.mean


def _r_population(readout: Readout, rows: torch.Tensor, matrix: torch.Tensor | None) -> dict[str, torch.Tensor]:
    total = torch.zeros(readout.unembed.shape[0], dtype=torch.float64, device=rows.device)
    square = torch.zeros_like(total)
    transported = rows if matrix is None else rows @ matrix.T
    lse, lse_neg = [], []
    for chunk in transported.split(ROW_CHUNK):
        logits = readout.logits(chunk)
        total += logits.sum(0, dtype=torch.float64)
        square += logits.pow(2).sum(0, dtype=torch.float64)
        lse.append(logits.logsumexp(-1))
        lse_neg.append(logits.neg().logsumexp(-1))
    mean = total / len(rows)
    return {
        "rho": readout.rho(transported), "lse": torch.cat(lse), "lse_neg": torch.cat(lse_neg),
        "mean": mean, "std": (square / len(rows) - mean.pow(2)).clamp_min(R_STD_FLOOR ** 2).sqrt(),
    }


def _s_covectors(embeddings: EmbeddingStats, u: torch.Tensor) -> dict[str, torch.Tensor]:
    return {
        "norm": u.norm(dim=-1).clamp_min(1e-12),
        "footprint_std": ((u @ embeddings.cov.float()) * u).sum(-1).clamp_min(1e-30).sqrt(),
    }


def _s_contrast(embeddings: EmbeddingStats, u: torch.Tensor) -> dict[str, torch.Tensor]:
    """Each token's mean and std of ``unit(u) · ẽ_v`` across the rows: linear and quadratic in the
    token's embedding, so the rows enter through their mean and covariance alone."""
    unit = (u / u.norm(dim=-1, keepdim=True).clamp_min(1e-12)).double()
    centre = unit.mean(0)
    spread = unit.T @ unit / len(unit) - torch.outer(centre, centre)
    mean, variance = [], []
    for ids in torch.arange(len(embeddings.weight), device=u.device).split(VOCAB_CHUNK):
        rows = _centred(embeddings, ids).double()
        mean.append(rows @ centre)
        variance.append(((rows @ spread) * rows).sum(-1))
    return {"mean": torch.cat(mean), "std": torch.cat(variance).clamp_min(S_STD_FLOOR ** 2).sqrt()}


def _norm_derivatives(
    block: BlockSpec, entering: Iterator[torch.Tensor], device: torch.device,
) -> dict[str, torch.Tensor]:
    """Each head norm's true derivative averaged over the residuals entering the block, ``[heads,
    hd, hd]``: with ``x`` a projection's output and ``r`` its norm's scale, ``diag(g)·E[w(r I −
    r³ x xᵀ/hd)]``, a position weighted by the input norm's own scale ``w``."""
    attention = block.mixer
    norms: dict[str, tuple[NormSpec, torch.Tensor]] = {
        role: (norm, rows.to(device))
        for role, norm, rows in (
            ("query", attention.q_norm, qk_query_read_directions(block)),
            ("key", attention.k_norm, qk_key_read_directions(block)),
        ) if norm is not None
    }
    if not norms:
        return {}
    width = attention.head_dim
    first: dict[str, torch.Tensor] = {}
    third: dict[str, torch.Tensor] = {}
    count = 0
    for residuals in entering:
        scale = torch.rsqrt(residuals.pow(2).mean(-1) + block.n1.eps)
        for role, (norm, rows) in norms.items():
            x = ((residuals * scale[:, None]) @ rows.T).unflatten(-1, (-1, width)).double()
            r = torch.rsqrt(x.pow(2).mean(-1) + norm.eps)
            weight = r * scale[:, None]
            first[role] = first.get(role, 0) + weight.sum(0)
            third[role] = third.get(role, 0) + torch.einsum("nh,nhi,nhj->hij", weight * r.pow(2), x, x)
        count += len(residuals)
    eye = torch.eye(width, device=device, dtype=torch.float64)
    return {
        role: (
            norm.effective_weight(torch.float64).to(device)[None, :, None]
            * (first[role][:, None, None] * eye - third[role] / width) / count
        ).float()
        for role, (norm, _rows) in norms.items()
    }


def whitened_norms(rows: torch.Tensor, vectors: torch.Tensor) -> torch.Tensor:
    """``sqrt(vᵀ Σ⁻¹ v)`` of each row of ``vectors`` under the core pack's whitener: ``Σ`` the
    neutral ``rows``' covariance plus its mean diagonal."""
    x = rows.double()
    x = x - x.mean(0)
    v = vectors.double()
    documents, width = x.shape
    ridge = x.pow(2).sum() / (documents * width)
    projected = v @ x.T
    gram = x @ x.T + documents * ridge * torch.eye(documents, dtype=x.dtype, device=x.device)
    solved = torch.linalg.solve(gram, projected.T).T
    return ((v.pow(2).sum(-1) - (projected * solved).sum(-1)) / ridge).clamp_min(0.0).sqrt()


@torch.inference_mode()
def layer_statistics(
    spec: StackSpec, layer: int, lens: LensMatrix, readout: Readout, embeddings: EmbeddingStats,
    neutral_rows: torch.Tensor,
) -> dict[str, torch.Tensor]:
    """Every statistic of ``layer``, by name, fp32 on the CPU; ``neutral_rows`` is ``[L, N, d]``.
    The model may stay on the CPU: the work runs where ``readout`` and ``embeddings`` are."""
    block = spec.blocks[layer]
    attention = block.mixer
    if (
        not isinstance(attention, AttentionSpec) or attention.is_gated or attention.bq is not None
        or attention.v_norm is not None or block.n1.centred
    ):
        raise ValueError(f"layer {layer}: unit statistics cover plain softmax attention behind an RMS norm")
    device = readout.unembed.device
    writes = mlp_write_directions(block).T.to(device)
    reads = mlp_read_directions(block)
    plus, minus = reads.pos.to(device), (-reads.pos if reads.neg is None else reads.neg).to(device)
    out: dict[str, torch.Tensor] = {}

    for site, direction, populations in (
        ("out", "write", {"writes": writes}),
        ("mid", "read", {"fires+": plus, "fires-": minus}),
    ):
        through_r = lens("R", site, direction, layer)
        through_s = lens("S", site, direction, layer)
        pulled = []
        for name, rows in populations.items():
            statistics = _r_population(readout, rows, through_r)
            if name != "writes":
                del statistics["lse_neg"]
            out |= {f"R.{name}.{part}": value for part, value in statistics.items()}
            pulled.append(rows @ through_s)
            out |= {f"S.{name}.{part}": value for part, value in _s_covectors(embeddings, pulled[-1]).items()}
        pooled = "writes" if site == "out" else "fires"
        out |= {f"S.{pooled}.{part}": value for part, value in _s_contrast(embeddings, torch.cat(pulled)).items()}

    kept = embeddings.keep.nonzero().squeeze(1)
    kept = kept[kept < len(readout.unembed)]
    out |= {
        f"heads.norm_derivative.{role}": value for role, value in _norm_derivatives(
            block,
            iter((neutral_rows[layer - 1].to(device),)) if layer > 0 else (
                embeddings.weight[ids].float() * embeddings.scale for ids in kept.split(VOCAB_CHUNK)
            ),
            device,
        ).items()
    }

    # A head's OV map reads token v by its footprint in the residual entering the block and writes
    # at mid: M[u, v] = A_u · B_v.
    def per_head(rows: Callable[[torch.Tensor], torch.Tensor], factor: torch.Tensor) -> torch.Tensor:
        products = torch.cat([rows(ids) @ factor for ids in kept.split(VOCAB_CHUNK)])
        return products.unflatten(-1, (attention.n_heads, attention.head_dim))

    def embedded(ids: torch.Tensor) -> torch.Tensor:
        return _centred(embeddings, ids)

    def unembedded(ids: torch.Tensor) -> torch.Tensor:
        return readout.unembed[ids] * readout.gain

    values = ov_value_read_directions(block).T.to(device)
    if layer > 0:
        values = lens("S", "out", "read", layer - 1).T @ values
    outputs = ov_write_directions(block).to(device)
    b = per_head(embedded, values)
    for family in ("R", "S"):
        matrix = lens(family, "mid", "write", layer)
        a = per_head(unembedded, matrix @ outputs) if family == "R" else per_head(embedded, matrix.T @ outputs)
        z = own_token_z(a, b)
        out[f"{family}.heads.ov.mean"] = z.mean(1)
        out[f"{family}.heads.ov.std"] = z.std(1).clamp_min(HEAD_STD_FLOOR)

    out["neurons.write_norms"] = whitened_norms(neutral_rows[layer].to(device), writes)
    return {name: value.to("cpu", torch.float32).contiguous() for name, value in out.items()}


def split_population(statistics: Mapping[str, torch.Tensor]) -> tuple[dict[str, torch.Tensor], dict[str, torch.Tensor]]:
    """``(reads, contrast)``: what every unit read needs, apart from the per-token statistics only
    ``hide_hubs`` and ``top`` read."""
    contrast = {
        name: value for name, value in statistics.items()
        if name[:2] in ("R.", "S.") and name.endswith((".mean", ".std"))
    }
    return {name: value for name, value in statistics.items() if name not in contrast}, contrast
