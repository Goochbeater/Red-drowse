"""The smallest translator, data/interpreter.mind: two million numbers that turn a phrase of Daughter's into English, and English into
its characters, for as long as the larger ones (translator.py, student.py) are still on their way.

    python interpreter.py train <work> [minutes]     from phrases.jsonl and lines.jsonl (teacher.py) to interpreter.pt
    python interpreter.py pack <work> <out.mind>     as the page has it

It is a transformer with three layers to read and three to say it over, of which the page's src/hosted/daughter/mind/interpreter.ts
is the other half. Ours had 14 minutes on an M1 Max. Needs torch and tokenizers."""
import collections
import json
import math
import random
import re
import struct
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from teacher import LETTERS, rows

WIDTH, HEADS, INNER, READS, SAYS, PIECES, LONG = 160, 5, 384, 3, 3, 2000, 40
PLACE = {letter: n for n, letter in enumerate(LETTERS)}
WORDS = r"[a-z0-9']+|[^\sa-z0-9']"


def english(text):
    text = text.strip().replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("—", ", ").replace("–", "-").replace("…", "")
    text = re.sub(r"\s+", " ", re.sub(r'["*()\[\]]', "", text)).strip(" .,;:-'")
    text = re.sub(r"\s*,\s*", ", ", text).lower()
    return text if re.fullmatch(r"[a-z0-9',?! -]+", text) else None


def right(zh, en):
    """Two words the teacher had wrong, by the dictionary: 梨 is a pear, and to 疼 someone is to hold them dear."""
    if "梨" in zh and "桃" not in zh:
        en = re.sub("peach", "pear", re.sub("Peach", "Pear", en))
    if re.search("疼[我你妳她他誰妹姊娘兒]|[我你妳她他都也]疼", zh):
        for was, put in ((r"(aches?|hurts?|pains?) for", "cherish"), ("(hurting|aching)", "cherishing"), ("(hurts|pains|aches)", "cherishes"), ("(hurt|pain|ache)", "cherish")):
            en = re.sub(rf"\b{was}\b", put, en, flags=re.I)
    return en


def pairs(work):
    phrases, lines = [], []
    for zh, en, count in rows(work / "phrases.jsonl"):
        en = english(right(zh, en))
        if en and all(c in PLACE for c in zh) and len(en.split()) <= 3 + 2.2 * len(zh) and not re.search(r"character|chinese|translat|literally", en):
            phrases.append((zh, en, count))
    for row in rows(work / "lines.jsonl"):
        en, zh, mark = english(row["en"].rstrip(".?!")), row["zh"].strip(), row["en"].strip()[-1:]
        if en and zh and all(c in PLACE for c in zh) and len(zh) <= 24:
            lines.append((en + (mark if mark in ("?", "!") else ""), zh))
    return phrases, lines


def pieces_of(phrases, lines):
    """English in pieces: learned by merging, then always cut the greedy way, the longest first, so that a page can do the same."""
    from tokenizers import Tokenizer, models, pre_tokenizers, trainers

    words = collections.Counter(w for _, en, _ in phrases for w in re.findall(WORDS, en)) + collections.Counter(w for en, _ in lines for w in re.findall(WORDS, en))
    merger = Tokenizer(models.BPE())
    merger.pre_tokenizer = pre_tokenizers.WhitespaceSplit()
    merger.train_from_iterator((" ".join([f"▁{w}"] * min(n, 400)) for w, n in words.items()), trainers.BpeTrainer(vocab_size=PIECES * 2, min_frequency=2, show_progress=False))
    letters = sorted({c for w in words for c in w})
    first = letters + [f"▁{c}" for c in letters]
    return (first + [piece for piece, _ in sorted(merger.get_vocab().items(), key=lambda one: one[1]) if piece not in first and piece != "▁"])[: PIECES - 4]


class Tongue:
    """What is read and written: Daughter's characters, then the pieces of English, then the marks that say which way to go."""

    def __init__(self, pieces):
        self.pieces, self.own, self.many = pieces, len(LETTERS), len(LETTERS) + len(pieces) + 4
        self.of, self.most = {piece: self.own + n for n, piece in enumerate(pieces)}, max(map(len, pieces))
        self.to_english, self.to_chinese, self.end, _ = range(self.many - 4, self.many)

    def letters(self, zh):
        return [PLACE[c] for c in zh]

    def cut(self, en):
        out = []
        for word in re.findall(WORDS, en):
            word, at = f"▁{word}", 0
            while at < len(word):
                size = next((size for size in range(min(len(word) - at, self.most), 0, -1) if word[at : at + size] in self.of), 0)
                if size:
                    out.append(self.of[word[at : at + size]])
                at += size or 1
        return out

    def said(self, ids):
        if ids and ids[0] < self.own:
            return "".join(LETTERS[n] for n in ids if n < self.own)
        return re.sub(r"\s+([,?!-])", r"\1", "".join(self.pieces[n - self.own] for n in ids if self.own <= n < self.many - 4).replace("▁", " ").strip())


settled = lambda x: x / (x.pow(2).mean(-1, keepdim=True) + 1e-6).sqrt()


class Look(nn.Module):
    def __init__(self):
        super().__init__()
        self.q, self.k, self.v, self.o = (nn.Linear(WIDTH, WIDTH, bias=False) for _ in range(4))

    def forward(self, x, over, seen):
        many, long, _ = x.shape
        q, k, v = (turn(a).view(many, -1, HEADS, WIDTH // HEADS).transpose(1, 2) for turn, a in ((self.q, x), (self.k, over), (self.v, over)))
        return self.o(F.scaled_dot_product_attention(q, k, v, attn_mask=seen).transpose(1, 2).reshape(many, long, WIDTH))


class Layer(nn.Module):
    def __init__(self, says):
        super().__init__()
        self.own, self.over, self.drop = Look(), Look() if says else None, nn.Dropout(0.1)
        self.a, self.b = nn.Linear(WIDTH, INNER, bias=False), nn.Linear(INNER, WIDTH, bias=False)

    def forward(self, x, seen, read=None, all_=None):
        n = settled(x)
        x = x + self.drop(self.own(n, n, seen))
        if self.over is not None:
            x = x + self.drop(self.over(settled(x), read, all_))
        return x + self.drop(self.b(F.relu(self.a(settled(x)))))


class Interpreter(nn.Module):
    def __init__(self, many):
        super().__init__()
        self.words, self.here, self.there, self.drop = nn.Embedding(many, WIDTH), nn.Embedding(LONG, WIDTH), nn.Embedding(LONG, WIDTH), nn.Dropout(0.1)
        self.enc, self.dec = nn.ModuleList(Layer(False) for _ in range(READS)), nn.ModuleList(Layer(True) for _ in range(SAYS))
        for p in self.parameters():
            nn.init.normal_(p, std=WIDTH**-0.5 * 0.7)
        for part, std in ((self.words, 0.06), (self.here, 0.04), (self.there, 0.04)):
            nn.init.normal_(part.weight, std=std)
        for layer in [*self.enc, *self.dec]:
            for turn in [layer.own.o, layer.b] + ([layer.over.o] if layer.over is not None else []):
                turn.weight.data.mul_(0.4)

    def read(self, source):
        seen = (source != -1)[:, None, None]
        x = self.drop(self.words(source.clamp_min(0)) + self.here.weight[: source.shape[1]])
        for layer in self.enc:
            x = layer(x, seen)
        return settled(x), seen

    def say(self, read, seen, said):
        long = said.shape[1]
        x, before = self.drop(self.words(said) + self.there.weight[:long]), torch.ones(long, long, dtype=torch.bool, device=said.device).tril()
        for layer in self.dec:
            x = layer(x, before, read, seen)
        return settled(x) @ self.words.weight.T


def near(a, b):
    grams = lambda text: collections.Counter(text[i : i + n] for n in (1, 2, 3) for i in range(len(text) - n + 1))
    x, y = grams(a), grams(b)
    return 2 * sum((x & y).values()) / max(1, sum(x.values()) + sum(y.values()))


def train(work, minutes=14.0):
    random.seed(5)
    torch.manual_seed(5)
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    phrases, lines = pairs(work)
    tongue = Tongue(pieces_of(phrases, lines))
    random.shuffle(phrases)
    held, phrases, held_lines, lines = phrases[:600], phrases[600:], lines[:400], lines[400:]
    # What it says often is worth more than what it said once. Its phrases are learned the other way too, at a lower weight.
    data = [((tongue.to_english, tongue.letters(zh), tongue.cut(en)), count**0.35) for zh, en, count in phrases]
    data += [((tongue.to_chinese, tongue.cut(en), tongue.letters(zh)), 2.0) for en, zh in lines]
    data += [((tongue.to_chinese, tongue.cut(en), tongue.letters(zh)), 0.5) for zh, en, _ in phrases]
    data = [(one, weight) for one, weight in data if one[1] and one[2] and len(one[1]) < LONG and len(one[2]) < LONG - 1]
    items, weights, size = [one for one, _ in data], torch.tensor([weight for _, weight in data], dtype=torch.float64), 512
    net = Interpreter(tongue.many).to(device)
    print(f"{sum(p.numel() for p in net.parameters()):,} numbers, {len(items):,} pairs", flush=True)
    opt = torch.optim.AdamW(net.parameters(), lr=1, betas=(0.9, 0.98), weight_decay=0.02)
    kept = {name: p.detach().clone() for name, p in net.state_dict().items()}

    def ready(chunk):
        source, target = [[to, *a][:LONG] for to, a, _ in chunk], [b[: LONG - 1] for *_, b in chunk]
        high, wide = -(-max(map(len, source)) // 4) * 4, -(-(max(map(len, target)) + 1) // 4) * 4
        rows_ = ([a + [-1] * (high - len(a)) for a in source], [[to, *b] + [tongue.end] * (wide - 1 - len(b)) for (to, _, _), b in zip(chunk, target)], [b + [tongue.end] + [-100] * (wide - 1 - len(b)) for b in target])
        return (torch.tensor(a, device=device) for a in rows_)

    @torch.no_grad()
    def answers(prompts):
        net.eval()
        out, ids, spare = [], torch.arange(tongue.many, device=device)[None], tongue.many - 4
        for k in range(0, len(prompts), 200):
            source, _, _ = ready([(to, a, [0]) for to, a in prompts[k : k + 200]])
            read, seen = net.read(source)
            said = source[:, :1].clone()
            for _ in range(34):
                score, chinese = net.say(read, seen, said)[:, -1], (said[:, 0] == tongue.to_chinese)[:, None]
                never = torch.where(chinese, (ids >= tongue.own) & (ids != tongue.end) | (ids < 2), ids < tongue.own) | (ids >= spare) & (ids != tongue.end)
                said = torch.cat([said, score.masked_fill(never, -1e9).argmax(-1, keepdim=True)], 1)
            out += [tongue.said(row[1 : row.index(tongue.end) if tongue.end in row else None]) for row in said.tolist()]
        net.train()
        return out

    def judge():
        now = {name: p.clone() for name, p in net.state_dict().items()}
        net.load_state_dict(kept)
        for way, asked, wanted in (("to English", [(tongue.to_english, tongue.letters(zh)) for zh, *_ in held], [en for _, en, _ in held]), ("to Chinese", [(tongue.to_chinese, tongue.cut(en)) for en, _ in held_lines], [zh for _, zh in held_lines])):
            said = answers(asked) if asked else []
            print(f"   {way}: {sum(map(near, said, wanted)) / max(1, len(said)):.3f} near;", " | ".join(f"{a} ({b})" for a, b in list(zip(said, wanted))[:5]), flush=True)
        net.load_state_dict(now)

    began, step, told, queue = time.time(), 0, 0.0, []
    while (part := (time.time() - began) / 60 / minutes) < 1:
        if not queue:
            order = torch.multinomial(weights, size * 400, replacement=True).tolist()
            # (Those of about a length go together.)
            for k in range(0, len(order), size * 40):
                near_ = sorted(order[k : k + size * 40], key=lambda i: len(items[i][1]) + len(items[i][2]))
                queue += [near_[n : n + size] for n in range(0, len(near_), size)]
            random.shuffle(queue)
        source, said, wanted = ready([items[i] for i in queue.pop()])
        for group in opt.param_groups:
            group["lr"] = 1.6e-3 * min(1, (step + 1) / 400) * (0.02 + 0.98 * (0.5 + 0.5 * math.cos(math.pi * part)))
        loss = F.cross_entropy(net.say(*net.read(source), said).flatten(0, 1), wanted.flatten(), label_smoothing=0.05)
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
        step += 1
        with torch.no_grad():
            for name, p in net.state_dict().items():
                kept[name].lerp_(p, 1 - min(0.998, (step + 1) / (step + 12)))
        if part - told > 0.125:
            told = part
            print(f"{step} steps, {time.time() - began:.0f} s, loss {loss.item():.3f}", flush=True)
            judge()
    judge()
    torch.save({"net": {name: p.cpu() for name, p in kept.items()}, "pieces": tongue.pieces}, work / "interpreter.pt")
    print(f"done after {step} steps", flush=True)


def pack(work, out):
    """Every matrix in bytes, a scale to each of its rows."""
    saved = torch.load(work / "interpreter.pt", map_location="cpu", weights_only=True)
    about = json.dumps(dict(pieces=saved["pieces"], width=WIDTH, heads=HEADS, inner=INNER, layers=[READS, SAYS], long=LONG, letters=len(LETTERS)), ensure_ascii=False).encode()
    names = ["words", "here", "there"]
    for side, many, parts in (("enc", READS, ["own"]), ("dec", SAYS, ["own", "over"])):
        for n in range(many):
            names += [f"{side}.{n}.{part}.{turn}" for part in parts for turn in "qkvo"] + [f"{side}.{n}.a", f"{side}.{n}.b"]
    body = b"INTERPRT" + struct.pack("<I", len(about)) + about
    for name in names:
        whole = saved["net"][f"{name}.weight"].double().numpy()
        scale = (np.abs(whole).max(1) / 127).astype("<f4")
        body += scale.tobytes() + np.clip(np.rint(whole / np.maximum(scale[:, None], 1e-30)), -127, 127).astype(np.int8).tobytes()
    Path(out).write_bytes(body)
    print(f"{len(body):,} bytes")


if __name__ == "__main__":
    what, folder, *more = sys.argv[1:]
    train(Path(folder), *map(float, more)) if what == "train" else pack(Path(folder), more[0])
