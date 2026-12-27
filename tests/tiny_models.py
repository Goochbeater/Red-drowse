"""Tiny random checkpoints of the hosted models' architectures, for CPU tests.

Each is a real Transformers causal LM (random weights, 3 layers of width 32) with a byte-level
tokenizer that has no merges: one token per UTF-8 byte after the family's special tokens, so it
encodes any text exactly.
"""

from __future__ import annotations

from pathlib import Path

import torch
import transformers
from tokenizers import Tokenizer, decoders, models, pre_tokenizers

LAYERS, WIDTH, HEADS = 3, 32, 4

SPECIALS = {
    "gemma3_text": ("<pad>", "<bos>", "<end_of_turn>", "<start_of_turn>"),
    "qwen3": ("<|endoftext|>", "<|im_end|>", "<|im_start|>"),
    "gpt2": ("<|endoftext|>",),
    "gpt_neox": ("<|endoftext|>",),
}
CONFIG = {
    "gemma3_text": {"query_pre_attn_scalar": 8, "sliding_window": 4096, "head_dim": 8, "num_key_value_heads": 2},
    "qwen3": {"head_dim": 8, "num_key_value_heads": 2},
    "gpt2": {},
    "gpt_neox": {"rotary_pct": 0.25, "use_parallel_residual": True},
}


def byte_tokenizer(family: str) -> transformers.PreTrainedTokenizerFast:
    specials = SPECIALS[family]
    vocabulary = {token: index for index, token in enumerate((*specials, *sorted(pre_tokenizers.ByteLevel.alphabet())))}
    backend = Tokenizer(models.BPE(vocab=vocabulary, merges=[]))
    backend.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False, use_regex=False)
    backend.decoder = decoders.ByteLevel()
    return transformers.PreTrainedTokenizerFast(
        tokenizer_object=backend, pad_token=specials[0], eos_token=specials[min(2, len(specials) - 1)],
        additional_special_tokens=list(specials),
    )


def write_tiny_checkpoint(directory: Path, family: str, seed: int = 0) -> Path:
    tokenizer = byte_tokenizer(family)
    config = transformers.AutoConfig.for_model(
        family, vocab_size=len(tokenizer), hidden_size=WIDTH, intermediate_size=2 * WIDTH, num_hidden_layers=LAYERS,
        num_attention_heads=HEADS, max_position_embeddings=4096, pad_token_id=0, bos_token_id=0,
        eos_token_id=tokenizer.eos_token_id, tie_word_embeddings=False, **CONFIG[family],
    )
    torch.manual_seed(seed)
    model = transformers.AutoModelForCausalLM.from_config(config)
    with torch.no_grad():
        for name, parameter in model.named_parameters():
            if "norm" in name or "ln_" in name:
                parameter.add_(0.1 * torch.randn_like(parameter))
    model.save_pretrained(directory)
    tokenizer.save_pretrained(directory)
    return directory
