"""data/translator.mind: Mozilla's translator from Chinese to English (translator.py), taught further on Daughter's own sentences and
Hy-MT3's English for them (teacher.py).

    python student.py pairs <work>                                       from verses-en.jsonl and lines-en.jsonl to pairs.json
    python student.py train <work> <mozilla> <cut.mind> <steps> [peak] [from.pt]          from pairs.json to student.pt
    python student.py pack <work> <mozilla> <out.mind>                   as the page has it

`mozilla` holds Mozilla's files for zh_hant-en, and `cut.mind` is what translator.py cuts out of them: the pieces of English that are in
it are kept, with those that the pairs add. It reads a character at a time rather than Mozilla's pieces of words, since many of
those never come up in what Daughter writes, and the first head of its last layer learns to look at the characters each
word was made from, which is what the page shows when a word is pointed at. Ours had 8,000 steps, and then 3,000 at half the rate on
pairs with more of the teacher's slips put right: about half an hour on an M1 Max, with PYTORCH_MPS_HIGH_WATERMARK_RATIO set so that it
leaves the Mac some memory. Needs torch and what translator.py needs."""
import collections
import gzip
import hashlib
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

import translator as mozilla
from teacher import rows

WIDTH, HEADS, READS, SAYS, END, UNKNOWN = mozilla.WIDTH, mozilla.HEADS, mozilla.READS, mozilla.SAYS, 0, 1
DATA = Path(__file__).parents[2] / "src/hosted/daughter/data"
key = lambda text: re.sub(r"[。！，\s]+$", "", re.sub(r"^[。？！，\s]+", "", text.replace("\n", "")))
full_stop = lambda text: text if re.search(r"[?!…]$", text) else f"{text}."


# What it is taught: each sentence once, in the wording it was given most often.

PART = r"(come|gone|been|heard|seen|had|forgotten|arrived|returned|loved|said|sung|known|told|written|waited|dreamed|dreamt|asked|lived|become|left|lost|found|grown|kept|given|taken|slept|brought|already|also|not|never|always|just|finally|only|once|long|\w+ed)\b"
SPOKEN = [
    (r"\bI am(?= \w)", "I'm"), (r"\b(You|you|We|we|They|they) are(?= \w)", r"\1're"),
    (r"\b(It|it|He|he|She|she|That|that|There|there|What|what|Who|who|Where|where|Here|here) is(?= (?!it\b|he\b|she\b)\w)", r"\1's"),
    (rf"\b(I|You|you|We|we|They|they) have(?= {PART})", r"\1've"), (r"\b(do|does|did|is|are|was|were|has|have|had|would|could|should) not\b", r"\1n't"),
    (r"\b(Do|Does|Did|Is|Are|Was|Were) not\b", r"\1n't"), (r"\bcannot\b|\bcan not\b", "can't"), (r"\bCannot\b", "Can't"), (r"\bwill not\b", "won't"),
    (r"\b(I|You|you|We|we|They|they|He|he|She|she|It|it) will(?= \w)", r"\1'll"),
]
IN_FULL = {"I'm": "I am", "you're": "you are", "it's": "it is", "he's": "he is", "she's": "she is", "they're": "they are", "we're": "we are"}


def spoken(text):
    """As one would say it: I'm, I've, don't, it's; but in full where the phrase ends with it."""
    text = text.replace("’", "'").replace("“", '"').replace("”", '"').strip()
    for was, put in SPOKEN:
        text = re.sub(was, put, text)
    return re.sub(r"\b(I'm|you're|it's|he's|she's|they're|we're)(?=[.,?!]|$| too[.,?!]?$)", lambda found: IN_FULL[found[1]], text)


def tidy(text):
    text = re.sub(r"[.,;:]+$", "", re.sub(r"\.{2,}$", "", re.sub(r"\s+", " ", text).strip())).strip()
    return text[:1].upper() + text[1:]


flat = lambda text: re.sub(r"[^a-z0-9' ]", "", text.lower()).strip()


def near(a, b, most=3):
    grams = lambda text: collections.Counter(text[i : i + n] for n in range(1, most + 1) for i in range(len(text) - n + 1))
    x, y = grams(a), grams(b)
    return 2 * sum((x & y).values()) / max(1, sum(x.values()) + sum(y.values()))


MOTHER, PLAIN = re.compile("(?<![姑新月])娘(?![子娘])"), {"愛我": "Love me", "你還記得": "You still remember", "愛了": "Loved"}


def right(zh, en):
    """Words the teacher had wrong now and then, by the dictionary: 梨 is a pear, 娘 a mother, 愛我 love me."""
    if "梨" in zh and "桃" not in zh:
        en = re.sub(r"\b(peach|lily|watermelon)\b", "pear", re.sub(r"\bPeach\b", "Pear", en))
    if MOTHER.search(zh):
        en = re.sub(r"\bgirl\b", "mother", re.sub(r"\b[Tt]he girl\b|\bGirl\b", "Mother", en))
    return PLAIN.get(key(zh), en)


FIRST = re.compile(r"\b(i|i'\w+|me|my|mine|myself|we|we'\w+|us|our|ours|ourselves|let's)\b", re.I)
DOES = "(還|也|又|都|再)*(記得|知道|聽|說|想|忘|來|在|愛|要|會|問|唱|看|喚|念)"


def turned(zh, en):
    """Whether it says of one of them what the sentence says of the other. Those are left out."""
    if re.search("我|吾", zh) and not FIRST.search(en):
        return True
    if re.search(f"^(你|妳){DOES}", zh) and re.match(r"I\b", en) or re.search(f"^我{DOES}", zh) and re.match(r"(You|Your)\b", en):
        return True
    if re.search("你還記得|你記得|你也記得", zh) and re.match(r"I('ll)? (still |also )*remember", en) and not re.search("我(還|也|都)*記得", zh):
        return True
    if not re.search("你|妳|君|爾|汝", zh) and re.search(r"\blove(s|d)? you\b", en, re.I):
        return True
    return bool(re.search("愛(你|妳)", zh) and not re.search("我|吾", zh) and re.search(r"\blove(s|d)? me\b", en, re.I))


def agreed(votes):
    """The wording that most of a sentence's translations come nearest to, and how many of them have it."""
    by = collections.defaultdict(collections.Counter)
    for text, n in votes.items():
        by[flat(text)][text] += n
    total = sum(votes.values())
    best = max(by, key=lambda k: (sum(by[k].values()) + 0.6 * sum(n * near(k, flat(text)) for text, n in votes.items()) / total, -len(k)))
    return by[best].most_common(1)[0][0], sum(by[best].values()) / total


def taught(work):
    """[a sentence, its English, where it is from, how often it was said, how many agreed]"""
    seen, out = collections.defaultdict(collections.Counter), []
    both = lambda row: ((key(zh), tidy(spoken(right(zh, en)))) for zh, en in zip(row.get("units", []), row.get("lines", [])))
    for row in rows(work / "verses-en.jsonl"):
        for zh, en in both(row):
            if zh and re.search(r"[A-Za-z]", en) and not turned(zh, en):
                seen[zh][en] += 1
    for zh, votes in seen.items():
        en, share = agreed(votes)
        out.append([zh, en, "verse", sum(votes.values()), round(share, 2)])
    for row in rows(work / "lines-en.jsonl"):
        if "lines" not in row:
            continue
        for zh, en in both(row):
            if zh and en and not turned(zh, en) and zh not in seen and len(en) < 14 + 9 * len(zh):
                out.append([zh, en, "line", 1, 1.0])
                seen[zh][en] += 1
        # (What a person had written in English, where the characters say the same.)
        if len(row["units"]) == 1 and row.get("en"):
            own = tidy(spoken(row["en"]))
            if near(flat(own), flat(row["lines"][0])) > 0.55 and flat(own) != flat(row["lines"][0]):
                out.append([key(row["units"][0]), own, "own", 1, 1.0])
    return out


IRREGULAR = dict(pair.split(":") for pair in "came:come heard:hear said:say went:go gone:go sang:sing sung:sing knew:know known:know saw:see seen:see loved:love thought:think dreamed:dream dreamt:dream wrote:write written:write told:tell met:meet left:leave fell:fall fallen:fall blew:blow flew:fly grew:grow stood:stand sat:sit held:hold gave:give given:give took:take taken:take forgot:forget forgotten:forget kept:keep lost:lose found:find slept:sleep am:be is:be are:be was:be were:be been:be me:i my:i mine:i your:you yours:you years:year flowers:flower blossoms:flower blossom:flower blooms:bloom".split())


def stem(word):
    word = word.lower()
    word = word[:-2] if word.endswith("'s") else re.sub(r"'(m|ve|re|ll|d)$", "", word)
    word = IRREGULAR.get(word, word)
    for end, put in (("ies", "y"), ("ing", ""), ("ed", ""), ("es", ""), ("s", "")):
        if word.endswith(end) and len(word) - len(end) >= 3:
            return word[: -len(end)] + put
    return word[:-1] if len(word) > 4 and word.endswith("e") else word


def linked(taught_):
    """For each English word, the characters it came from: IBM's first model, taught by the pairs and by the page's glossary, and then
    the likeliest for the word's place."""
    glossary = json.loads((DATA / "glossary.json").read_text())
    ids, letters, pairs_, bare = {}, {"": 0}, [], lambda word: stem(re.sub(r"[^\w']", "", word))

    def add(zh, words, weight):
        pairs_.append(([0] + [letters.setdefault(c, len(letters)) for c in zh if c not in "，？ "], [ids.setdefault(w, len(ids)) for w in words if w], weight))

    for zh, en, _, n, _ in taught_:
        add(zh, [bare(word) for word in en.split(" ")], 1 + math.log2(n))
    for letter, entry in glossary.items():
        for gloss in re.split(r"[,;/]| or ", f"{entry[1]}, {entry[2] if len(entry) > 2 else ''}"):
            words = [stem(w) for w in re.findall(r"[a-z']+", gloss.lower()) if w not in ("a", "the", "to", "of", "be")]
            if words and len(words) < 4:
                add(letter, words, 6)
    pairs_ = [pair for pair in pairs_ if pair[1]]
    f = np.concatenate([np.repeat(np.array(a), len(b)) for a, b, _ in pairs_])
    e = np.concatenate([np.tile(np.array(b), len(a)) for a, b, _ in pairs_])
    weight = np.concatenate([np.full(len(a) * len(b), w) for a, b, w in pairs_])
    group, n = [], 0
    for a, b, _ in pairs_:
        group.append(np.tile(np.arange(n, n + len(b)), len(a)))
        n += len(b)
    group = np.concatenate(group)
    cell, inverse = np.unique(f.astype(np.int64) * len(ids) + e, return_inverse=True)
    own, t, prior = cell // len(ids), np.ones(len(cell)), np.where(f == 0, 0.35, 1.0)
    for _ in range(12):
        p = t[inverse] * prior
        p = p / np.bincount(group, p)[group] * weight
        got = np.bincount(inverse, p, len(cell)) + 1e-3
        t = got / np.bincount(own, got)[own]
    table = {(int(c // len(ids)), int(c % len(ids))): float(v) for c, v in zip(cell, t)}

    def links(zh, en):
        """A word's characters by their places, written as digits and what follows them."""
        real, words, out = [i for i, c in enumerate(zh) if c not in "，？ "], en.split(" "), []
        for j, one in enumerate(words):
            word = ids.get(bare(one))
            if word is None or not real:
                out.append("")
                continue
            score = [table.get((letters.get(zh[i], -1), word), 0) * math.exp(-1.6 * abs((k + 0.5) / len(real) - (j + 0.5) / len(words))) for k, i in enumerate(real)]
            none, best = 0.35 * table.get((0, word), 0), max(score)
            first = sorted(range(len(real)), key=lambda k: -score[k])[:2]
            out.append("" if best < 1e-4 or best < none else "".join(chr(48 + real[k]) for k in first if score[k] > 0.45 * best and score[k] >= none))
        return out

    return links


def pairs(work):
    all_ = taught(work)
    links = linked(all_)
    (work / "pairs.json").write_text(json.dumps([[*row, links(row[0], row[1])] for row in all_], ensure_ascii=False))
    print(dict(collections.Counter(row[2] for row in all_)))


# The model, as Marian has it: a transformer that reads, and one with simple recurrent units that says it over.


def bytes_(w):
    """As it will be kept: in whole numbers from -127 to 127, all worth the same."""
    by = w.detach().abs().max() / 127
    return w + (torch.round(w / by) * by - w).detach()


numbers = lambda a: nn.Parameter(torch.tensor(np.array(a)))


class Turn(nn.Module):
    def __init__(self, w, b=None):
        super().__init__()
        self.w, self.b = numbers(w), numbers(b.reshape(-1)) if b is not None else None

    def forward(self, x):
        return F.linear(x, bytes_(self.w), self.b)


class Settle(nn.Module):
    def __init__(self, old, name):
        super().__init__()
        self.scale, self.shift = (numbers(old.plain[f"{name}_ln_{part}"].reshape(-1)) for part in ("scale", "bias"))

    def forward(self, x):
        return F.layer_norm(x, (WIDTH,), self.scale, self.shift, 1e-9)


class Look(nn.Module):
    def __init__(self, old, name):
        super().__init__()
        self.q, self.k, self.v, self.o = (Turn(old.full[f"{name}_W{part}"], old.plain.get(f"{name}_b{part}")) for part in "qkvo")
        self.settle = Settle(old, f"{name}_Wo")

    def forward(self, x, over, none):
        q, k, v = (turn(a).view(a.shape[0], a.shape[1], HEADS, WIDTH // HEADS).transpose(1, 2) for turn, a in ((self.q, x), (self.k, over), (self.v, over)))
        score = (q @ k.transpose(2, 3) / math.sqrt(WIDTH // HEADS)).masked_fill(none[:, None, None], -1e9)
        found = (score.softmax(-1) @ v).transpose(1, 2).reshape(x.shape)
        return self.settle(x + F.dropout(self.o(found), 0.1, self.training)), score[:, 0].log_softmax(-1)


class Think(nn.Module):
    def __init__(self, old, name):
        super().__init__()
        self.on, self.back = (Turn(old.full[f"{name}_W{part}"], old.plain.get(f"{name}_b{part}")) for part in "12")
        self.settle = Settle(old, f"{name}_ffn")

    def forward(self, x):
        return self.settle(x + F.dropout(self.back(F.dropout(F.relu(self.on(x)), 0.05, self.training)), 0.1, self.training))


class Cell(nn.Module):
    def __init__(self, old, name):
        super().__init__()
        self.cell, self.gate = Turn(old.full[f"{name}_rnn_W"]), Turn(old.full[f"{name}_rnn_Wf"], old.plain[f"{name}_rnn_bf"])
        self.settle = Settle(old, f"{name}_rnn_ffn")

    def forward(self, x, had=None):
        gate, put = torch.sigmoid(self.gate(x)), self.cell(x)
        put, had, out = (1 - gate) * put, torch.zeros_like(x[:, 0]) if had is None else had, []
        for g, p in zip(gate.unbind(1), put.unbind(1)):
            had = g * had + p
            out.append(had)
        return self.settle(x + F.dropout(F.relu(torch.stack(out, 1)), 0.1, self.training)), had


class Student(nn.Module):
    def __init__(self, old, source, keep):
        super().__init__()
        names, whole = [old.cutter.id_to_piece(n) for n in range(old.cutter.get_piece_size())], old.full["encoder_Wemb"]
        alone = {piece: n for n, piece in enumerate(names) if len(piece) == 1}

        def first(c):
            """What a character begins as: Mozilla's own for it, or the mean of the pieces it is a part of."""
            if c in alone:
                return whole[alone[c]]
            of = [n for n, piece in enumerate(names) if c in piece and len(piece) < 4]
            return whole[of].mean(0) if of and c not in ("", "<unk>") else whole[END if c == "" else UNKNOWN]

        self.here, self.there = numbers(np.stack([first(c) for c in source])), numbers(old.full["decoder_Wemb"][keep])
        self.last = numbers(old.plain["decoder_ff_logit_out_b"].reshape(-1)[keep])
        self.reads = nn.ModuleList(nn.ModuleList([Look(old, f"encoder_l{n}_self"), Think(old, f"encoder_l{n}_ffn")]) for n in range(1, READS + 1))
        self.says = nn.ModuleList(nn.ModuleList([Cell(old, f"decoder_l{n}"), Look(old, f"decoder_l{n}_context"), Think(old, f"decoder_l{n}_ffn")]) for n in range(1, SAYS + 1))
        self.register_buffer("places", torch.tensor(np.stack([old.place(t) for t in range(100)])))

    def read(self, z, none):
        x = F.dropout(F.embedding(z.masked_fill(none, END), bytes_(self.here)) * math.sqrt(WIDTH) + self.places[: z.shape[1]], 0.1, self.training)
        for look, think in self.reads:
            x = think(look(x, x, none)[0])
        return x

    def forward(self, z, before):
        """The likelihood of each next piece, and where the first head of the last layer looks."""
        x, there, none = self.read(z, z < 0), bytes_(self.there), z < 0
        h = F.embedding(before.clamp(min=0), there) * math.sqrt(WIDTH) * (before >= 0)[..., None]
        h = F.dropout(h + self.places[: before.shape[1]], 0.1, self.training)
        for cell, look, think in self.says:
            h, _ = cell(h)
            h, looked = look(h, x, none)
            h = think(h)
        return h @ there.T + self.last, looked

    @torch.no_grad()
    def say(self, z):
        """The likeliest piece each time."""
        self.eval()
        x, there, none, had, said = self.read(z, z < 0), bytes_(self.there), z < 0, [None] * SAYS, []
        going, last = torch.ones(len(z), dtype=torch.bool, device=z.device), torch.zeros(len(z), WIDTH, device=z.device)
        for t in range(48):
            h = (last * math.sqrt(WIDTH) + self.places[t])[:, None]
            for n, (cell, look, think) in enumerate(self.says):
                h, had[n] = cell(h, had[n])
                h = think(look(h, x, none)[0])
            word = (h[:, 0] @ there.T + self.last).argmax(-1).masked_fill(~going, END)
            said.append(word)
            going, last = going & (word != END), there[word]
            if not going.any():
                break
        self.train()
        return [[n for n in line if n != END] for line in torch.stack(said, 1).tolist()]


def told_of(path):
    """What a .mind of translator.py's says of itself."""
    raw = Path(path).read_bytes()
    raw = gzip.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw
    return json.loads(raw[12 : 12 + struct.unpack_from("<I", raw, 8)[0]])


def train(work, folder, cut_, steps, peak=2.6e-4, before_=None, size=224):
    random.seed(5)
    torch.manual_seed(5)
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"
    old, before_ = mozilla.Model(folder), before_ and torch.load(before_, map_location="cpu", weights_only=True)
    plain = lambda text: text.replace("？", "?").replace("！", "!").replace("，", ",").replace("＊", "*")
    source = ["", "<unk>", "▁"] + list(dict.fromkeys(plain(c) for c in mozilla.LETTERS if c not in "\n ~"))
    place = {piece: n for n, piece in enumerate(source)}
    letters = lambda zh: [place["▁"]] + [place["▁"] if c in " \n" else place.get(c, UNKNOWN) for c in plain(zh + ("" if zh.endswith("？") else "。"))] + [END]
    pieces, all_ = lambda en: old.joiner.encode(full_stop(en)), json.loads((work / "pairs.json").read_text())
    known = {old.joiner.id_to_piece(n): n for n in range(old.joiner.get_piece_size())}
    if before_:
        keep = [int(n) for n in before_["keep"]]
    else:
        keep = [END] + sorted({known[piece] for piece in told_of(cut_)["to"] if known.get(piece, END) != END} | {n for _, en, *_ in all_ for n in pieces(en)} - {0, 1})
    new = {n: i for i, n in enumerate(keep)}
    all_ = [row for row in all_ if all(n in new for n in pieces(row[1]))]

    def one(row):
        """A sentence, its English in pieces, and where each piece is to look: at the characters its word came from, or at nothing."""
        zh, en, kind, count, _, links = row
        ids, word, where = pieces(en), -1, []
        for k, piece in enumerate(old.joiner.id_to_piece(n) for n in ids):
            word += piece.startswith("▁") or not k
            where.append([ord(c) - 47 for c in (links[word] if word < len(links) else "")] if re.search(r"\w", piece) else None)
        return letters(zh), [new[n] for n in ids] + [END], where + [None], kind, count

    held = lambda zh, kind: kind != "own" and int(hashlib.sha256(zh.encode()).hexdigest(), 16) % 1000 < (20 if kind == "line" else 14)
    aside = {row[0] for row in all_ if held(row[0], row[2])}
    learned, test = [one(row) for row in all_ if row[0] not in aside], [row for row in all_ if row[0] in aside and row[2] != "own"]
    learned = [row for row in learned if len(row[0]) < 60 and len(row[1]) < 60]
    print(f"{len(source)} characters read, {len(keep)} pieces written; {len(learned)} sentences to learn from, {len(test)} kept back", flush=True)

    model = Student(old, source, keep)
    if before_:
        model.load_state_dict(before_["weights"], strict=False)
    model = model.to(device)
    kept = {name: p.detach().clone() for name, p in model.named_parameters()}

    def batches():
        """Every sentence in turn, those of a length together, and so many of them that a batch takes about as much memory whatever its
        length. What Daughter says often comes up more often."""
        while True:
            turn = [row for row in learned for _ in range(1 if row[3] != "verse" else 1 + (random.random() < 0.34 * math.log2(1 + row[4])) + (row[4] > 24)) if row[3] != "own" or random.random() < 0.5]
            random.shuffle(turn)
            waits = collections.defaultdict(list)
            for row in turn:
                long = -(-len(row[1]) // 8) * 8
                many = min(size, 3584 // long)
                waits[long].append(row)
                if len(waits[long]) == many * 6:
                    part = sorted(waits.pop(long), key=lambda row: len(row[0]))
                    chunks = [part[i : i + many] for i in range(0, len(part), many)]
                    random.shuffle(chunks)
                    yield from chunks

    def ready(chunk):
        # (In few shapes, since a GPU keeps what it had for each.)
        long, wide = (-(-max(len(row[k]) for row in chunk) // 8) * 8 for k in (0, 1))
        z, out, looks = np.full((len(chunk), long), -1), np.full((len(chunk), wide), -1), np.zeros((len(chunk), wide, long), "f4")
        for i, (a, b, where, *_) in enumerate(chunk):
            z[i, : len(a)], out[i, : len(b)] = a, b
            for t, at in enumerate(where):
                if at is None:
                    continue
                if not at:
                    looks[i, t, 0] = 1
                for k, place_ in enumerate(at):
                    if place_ < len(a):
                        looks[i, t, place_] = 1.0 if len(at) == 1 else (0.62, 0.38)[k]
        before = np.concatenate([np.full((len(chunk), 1), -1), out[:, :-1]], 1)
        return (torch.tensor(a).to(device) for a in (z, out, before, looks))

    def judge(show):
        """The mean of its last thousand states, which is what is kept, on the sentences it never saw."""
        live = {name: p.detach().clone() for name, p in model.named_parameters()}
        for name, p in model.named_parameters():
            p.data.copy_(kept[name])
        said = []
        for i in range(0, len(test), 200):
            ids = [letters(row[0]) for row in test[i : i + 200]]
            said += model.say(torch.tensor([a + [-1] * (max(map(len, ids)) - len(a)) for a in ids], device=device))
        said = [old.joiner.decode([keep[n] for n in ids]) for ids in said]
        for kind in ("verse", "line"):
            own = [(near(a, full_stop(row[1]), 6), a == full_stop(row[1])) for a, row in zip(said, test) if row[2] == kind]
            print(f"   {kind}: {np.mean([a for a, _ in own]):.3f} near, {np.mean([b for _, b in own]):.3f} the same", flush=True)
        for i in random.sample(range(len(test)), min(show, len(test))):
            print(f"   {test[i][0]}  |  {said[i]}  |  {test[i][1]}", flush=True)
        for name, p in model.named_parameters():
            p.data.copy_(live[name])

    opt = torch.optim.AdamW(model.parameters(), lr=1, betas=(0.9, 0.98), eps=1e-8, weight_decay=0.0)
    began, feed = time.time(), batches()
    for n in range(steps):
        z, out, before, looks = ready(next(feed))
        logits, looked = model(z, before)
        loss, told = F.cross_entropy(logits.flatten(0, 1), out.flatten(), ignore_index=-1, label_smoothing=0.1), looks.sum(-1) > 0
        guide = -(looks * looked.clamp(min=-30)).sum(-1)[told].mean()
        for group in opt.param_groups:
            group["lr"] = peak * min(1, (n + 1) / 300) * (0.03 + 0.97 * 0.5 * (1 + math.cos(math.pi * min(1, n / steps))))
        opt.zero_grad(set_to_none=True)
        (loss + 0.12 * guide).backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        with torch.no_grad():
            torch._foreach_lerp_([kept[name] for name, _ in model.named_parameters()], [p.data for p in model.parameters()], 1 - min(0.999, (n + 1) / (n + 60)))
        if n % 60 == 59 and device == "mps":
            torch.mps.empty_cache()
        if (n + 1) % 200 == 0:
            print(f"{n + 1}: {loss.item():.3f}, looks {guide.item():.3f}, {time.time() - began:.0f} s", flush=True)
        if (n + 1) % 1000 == 0 or n + 1 == steps:
            judge(24 if n + 1 == steps else 5)
            torch.save({"weights": {name: p.cpu() for name, p in kept.items()}, "source": source, "keep": keep, "aside": sorted(aside)}, work / "student.pt")


def pack(work, folder, out):
    """In the shape that translator.py's cut() gives it, but for the list of what each piece may become, which it has no need of."""
    saved, old, parts, data = torch.load(work / "student.pt", map_location="cpu", weights_only=True), mozilla.Model(folder), [], []
    w = {name: p.float().numpy() for name, p in saved["weights"].items()}

    def put(name, a, by=0.0):
        a = np.ascontiguousarray(a)
        high, wide = (1, a.size) if a.ndim == 1 else a.shape
        parts.append([name, int(high), int(wide), float(by)])
        data.append(a.tobytes())

    def whole(name, a, sideways=False):
        by = np.abs(a).max() / 127
        a = np.clip(np.round(a / by), -127, 127).astype("i1")
        put(name, a.T if sideways else a, by)

    plain = lambda name, a: put(name, a.astype("<f4").reshape(-1))

    def turned_(name, of, sideways=False):
        whole(f"{name}.w", w[f"{of}.w"], sideways)
        if f"{of}.b" in w:
            plain(f"{name}.b", w[f"{of}.b"])

    def settled(name, of):
        plain(f"{name}.scale", w[f"{of}.settle.scale"])
        plain(f"{name}.shift", w[f"{of}.settle.shift"])

    def looks(name, of):
        for part in "qkvo":
            turned_(f"{name}.{part}", f"{of}.{part}")
        settled(name, of)

    def thinks(name, of):
        turned_(f"{name}.on", f"{of}.on")
        turned_(f"{name}.back", f"{of}.back", True)
        settled(name, of)

    whole("here", w["here"])
    whole("there", w["there"])
    plain("last", w["last"])
    for n in range(READS):
        looks(f"read{n + 1}.own", f"reads.{n}.0")
        thinks(f"read{n + 1}.think", f"reads.{n}.1")
    for n in range(SAYS):
        turned_(f"say{n + 1}.cell", f"says.{n}.0.cell")
        turned_(f"say{n + 1}.gate", f"says.{n}.0.gate")
        settled(f"say{n + 1}.own", f"says.{n}.0")
        looks(f"say{n + 1}.over", f"says.{n}.1")
        thinks(f"say{n + 1}.think", f"says.{n}.2")
    to = ["" if n == END else old.joiner.id_to_piece(int(n)) for n in saved["keep"]]
    about = {"from": saved["source"], "likely": [0] * len(saved["source"]), "to": to, "own": len(to), "width": WIDTH, "heads": HEADS, "inner": mozilla.INNER, "reads": READS, "says": SAYS, "parts": parts}
    text = json.dumps(about, ensure_ascii=False, separators=(",", ":")).encode()
    packed = gzip.compress(b"TRANSLAT" + struct.pack("<I", len(text)) + text + b"".join(data), 9, mtime=0)
    Path(out).write_bytes(packed)
    print(f"{sum(high * wide for _, high, wide, _ in parts):,} numbers, {len(packed) / 1e6:.2f} MB")


if __name__ == "__main__":
    what, folder, *more = sys.argv[1:]
    if what == "pairs":
        pairs(Path(folder))
    elif what == "train":
        train(Path(folder), more[0], more[1], int(more[2]), *map(float, more[3:4]), *more[4:5])
    else:
        pack(Path(folder), *more)
