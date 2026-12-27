"""The text the attention neurons are fitted and named on: the first rows of four datasets, at the revisions pinned in
`release-corpus/attention-corpus.json`.

    python corpus.py   ->  $ATTENTION_HOME/corpus/{dclm,zh,code,chat}.jsonl
"""
import json
import models


def strip_header(code: str) -> str:
    lines = code.splitlines(keepends=True)
    i = 0
    while i < len(lines) and (not lines[i].strip() or lines[i].lstrip().startswith("#")):
        i += 1
    return "".join(lines[i:])


out = models.HOME / "corpus"
out.mkdir(parents=True, exist_ok=True)
for s in models.CORPUS["datasets"]:
    name = s["name"]
    if (out / f"{name}.jsonl").exists():
        continue
    from datasets import load_dataset
    rows = []
    for i, row in enumerate(load_dataset(s["repository"], s["config"], split=s["split"], streaming=True, revision=s["revision"])):
        if i < s["first"]:
            continue
        item = {"messages": row["messages"][:4]} if name == "chat" else {"text": (strip_header(row["content"]) if name == "code" else row["text"])[:4000]}
        rows.append(item)
        if len(rows) == s["rows"]:
            break
    (out / f"{name}.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
    print(name, len(rows), s["revision"], flush=True)
