#!/usr/bin/env python3
"""Golden prompt ids for drowse-core's renderer in the browser (webui/scripts/prompt-goldens-check.mjs).

    prompt_goldens.py TOKENIZER_DIR GRAMMAR OUT.json

For a chat model's pinned tokenizer files (a directory holding the hosted repository's
``tokenizer.json`` and ``tokenizer_config.json`` at the locked revision), a set of conversations
through the model's own chat template, tokenized whole by Hugging Face.  ``GRAMMAR`` names the
built-in turn grammar the browser renders the same conversations with; it tokenizes them segment by
segment with melatonin's tokenizer, and the ids must be equal.

Each golden records the thinking it was rendered with.  A template with a think pair gets every
conversation twice, with ``enable_thinking`` passed either way (Qwen3's template defaults it on,
Qwen3.5's off); off closes the assistant's turn on an empty think block.  Conversations a chat
template cannot say, with cast labels or generating into the user's seat, are drowse-core's own
tests' (``tests/fixtures/prompt_render.json``).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from transformers import AutoTokenizer

#: ``(id, system, turns)``; a turn is ``(role, text)``.
SCENES = [
    ("single", None, [("user", "Hello there, how are you doing today?")]),
    ("system", "Answer briefly.", [("user", "What is the capital of France?")]),
    ("multi", None, [
        ("user", "Tell me a joke."), ("assistant", "Why did the chicken cross the road?"), ("user", "Why?"),
    ]),
    # A continuation after an assistant turn: the template closes that turn as the model was
    # trained (Qwen's empty think block), and the render matches it.
    ("continue", None, [("user", "Hi."), ("assistant", "Hello!")]),
    ("whitespace", None, [("user", "  padded  \n\n")]),
    ("unicode", None, [("user", "Café — naïve 日本語 🙂")]),
]


def main() -> None:
    directory, grammar, out = sys.argv[1:4]
    tokenizer = AutoTokenizer.from_pretrained(directory)
    thinks = "<think>" in (tokenizer.chat_template or "")
    cases = []
    for name, system, turns in SCENES:
        chat = ([{"role": "system", "content": system}] if system else []) + [
            {"role": role, "content": text} for role, text in turns
        ]
        for thinking in (True, False) if thinks else (False,):
            text = tokenizer.apply_chat_template(
                chat, add_generation_prompt=True, tokenize=False, **({"enable_thinking": thinking} if thinks else {}),
            )
            cases.append({
                "id": f"{name}-nothink" if thinks and not thinking else name, "system": system, "thinking": thinking,
                "turns": [{"role": role, "text": turn} for role, turn in turns],
                "ids": tokenizer(text, add_special_tokens=False)["input_ids"],
            })
    Path(out).write_text(json.dumps({"grammar": grammar, "cases": cases}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{grammar}: {len(cases)} golden prompts")


if __name__ == "__main__":
    main()
