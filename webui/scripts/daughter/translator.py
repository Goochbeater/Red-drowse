"""Cut Mozilla's models between Chinese and English down to what Daughter's page needs of them: data/translator.mind, from her
characters to English, and data/listener.mind, from English to her characters.

    python translator.py reach <mozilla> <sentences.json> <out.json>    which English it comes near to using for these sentences
    python translator.py cut <mozilla> <reach.json,...> <out.mind>      (for the second, lists of the English pieces to keep)
    python translator.py say <mozilla> <sentences.json> <out.json>      its answers, worked out in numpy, for the page's engine to be held to

`mozilla` holds the files of one of Firefox Translations' models (MPL 2.0), unpacked: zh_hant-en or en-zh_hant, from
https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/ and
  zh_hant-en/zh_hant_openlid_zh_tw_lr0002_WJi5Ozi7SZWC6hgfD5GhTA/exported/
  en-zh_hant/zh_hant_llmaat_finetune10M_qe8_f2_aQ8azdOMQOSBVjBDOVDIZQ/exported/
Needs numpy and sentencepiece (with its protobuf)."""
import collections
import gzip
import hashlib
import json
import math
import re
import struct
import sys
from multiprocessing import Pool
from pathlib import Path
import numpy as np
import sentencepiece
import sentencepiece.sentencepiece_model_pb2 as pieces_pb2

OUT, BACK = "zh_hanten", "enzh_hant"
WHOLE = {
    f"model.{OUT}.intgemm.alphas.bin": "0aee91790894458f5d367551f6edcd4c9cb97852c34f221bcbf9f4701ebcf0cd",
    f"lex.50.50.{OUT}.s2t.bin": "aa7daf6cfc85c0cd2c10e2944d66f6da55497c9c6408789f3adfded4074c2fb1",
    f"srcvocab.{OUT}.spm": "5cc6a76611dbf86219f109141533606b15ecb34eee83673bb86b2c16b14734db",
    f"trgvocab.{OUT}.spm": "7bf002db37c10d3b114cc5588d7fdcb16c57d0fd1e2c34354c22cc9f0b6c3c29",
    f"model.{BACK}.intgemm.alphas.bin": "559ab90d723a58c1f1e2ab7cc12137bc667af5ba3e325e3eb30b5cdc930db520",
    f"lex.50.50.{BACK}.s2t.bin": "d891404d1436a7334df12539fe30a26f9e9f2b80bd42fdb8b5f8849e8a1e942b",
    f"srcvocab.{BACK}.spm": "2266df70492162a249ab1c0154f929bd6098b246544c666c1a0d5a24dde7d2ea",
    f"trgvocab.{BACK}.spm": "22b91a4436d70b91ab8777c677252ab5fae2bc284d71f977df5206c110e3444c",
}
WIDTH, HEADS, INNER, READS, SAYS, END, UNKNOWN = 384, 8, 1536, 6, 4, 0, 1
LETTERS = json.loads(re.search(r'VOCABULARY = ("(?:[^"\\]|\\.)*")', (Path(__file__).parents[2] / "src/hosted/daughter/mind/letters.ts").read_text()).group(1))


class Model:
    """The model as Marian saved it. Its matrices are kept in bytes, each with one scale, and turned on their sides."""

    def __init__(self, folder):
        folder = Path(folder)
        self.pair = pair = OUT if (folder / f"srcvocab.{OUT}.spm").exists() else BACK
        for name, digest in WHOLE.items():
            if pair in name and hashlib.sha256((folder / name).read_bytes()).hexdigest() != digest:
                raise SystemExit(f"{name} is not the file this was written for")
        raw = (folder / f"model.{pair}.intgemm.alphas.bin").read_bytes()
        _, count = struct.unpack_from("<QQ", raw)
        heads = [struct.unpack_from("<QQQQ", raw, 16 + 32 * n) for n in range(count)]
        at, names, shapes = 16 + 32 * count, [], []
        for length, *_ in heads:
            names.append(raw[at : at + length].rstrip(b"\0").decode())
            at += length
        for _, _, dims, _ in heads:
            shapes.append(struct.unpack_from(f"<{dims}i", raw, at))
            at += 4 * dims
        at += 8 + struct.unpack_from("<Q", raw, at)[0]
        self.plain, self.bytes = {}, {}
        for name, (_, kind, _, size), shape in zip(names, heads, shapes):
            many = int(np.prod(shape))
            if name.startswith("special") or "QuantMultA" in name:
                pass
            elif kind == 0x404:
                self.plain[name] = np.frombuffer(raw, "<f4", many, at)
            else:
                # (An embedding is kept a word to a row; any other matrix by what comes out of it.)
                rows = shape if name.endswith("Wemb") else shape[::-1]
                self.bytes[name] = (np.frombuffer(raw, "i1", many, at).reshape(rows), 1 / struct.unpack_from("<f", raw, at + many)[0])
            at += size
        self.source, self.target = (folder / f"{side}vocab.{pair}.spm" for side in ("src", "trg"))
        self.cutter = sentencepiece.SentencePieceProcessor(model_file=str(self.source))
        self.joiner = sentencepiece.SentencePieceProcessor(model_file=str(self.target))
        raw = (folder / f"lex.50.50.{pair}.s2t.bin").read_bytes()
        *_, starts, entries = struct.unpack_from("<6Q", raw)
        self.starts, self.words = np.frombuffer(raw, "<u8", starts, 48), np.frombuffer(raw, "<u4", entries, 48 + 8 * starts)
        self.stands = {}
        self.full = {name: bytes_.astype("f4") * by for name, (bytes_, by) in self.bytes.items()}

    def may(self, piece):
        """The English pieces that a Chinese one may come to, leaving out the marks and bytes that head the list."""
        return [int(n) for n in self.words[int(self.starts[piece]) : int(self.starts[piece + 1])] if n > 273]

    # What follows is Marian's transformer with simple recurrent units, in numpy.
    def place(self, t):
        a = t * np.exp(-np.arange(WIDTH // 2) * math.log(10000) / (WIDTH // 2 - 1))
        return np.concatenate([np.sin(a), np.cos(a)]).astype("f4")

    def settle(self, x, name):
        x = x - x.mean(-1, keepdims=True)
        return x / np.sqrt((x**2).mean(-1, keepdims=True) + 1e-9) * self.plain[f"{name}_ln_scale"] + self.plain[f"{name}_ln_bias"]

    def turn(self, x, name, part):
        return x @ self.full[f"{name}_W{part}"].T + self.plain[f"{name}_b{part}"]

    def look(self, x, over, name):
        q, k, v = (self.turn(a, name, part).reshape(-1, HEADS, WIDTH // HEADS).transpose(1, 0, 2) for a, part in ((x, "q"), (over, "k"), (over, "v")))
        shares = q @ k.transpose(0, 2, 1) / math.sqrt(WIDTH // HEADS)
        shares = np.exp(shares - shares.max(-1, keepdims=True))
        found = (shares / shares.sum(-1, keepdims=True)) @ v
        return self.settle(x + self.turn(found.transpose(1, 0, 2).reshape(-1, WIDTH), name, "o"), f"{name}_Wo")

    def think(self, x, name):
        return self.settle(x + self.turn(np.maximum(self.turn(x, name, "1"), 0), name, "2"), f"{name}_ffn")

    def say(self, text, near=None, words=None):
        ids = self.cutter.encode(text) + [END]
        x = self.full["encoder_Wemb"][ids] * math.sqrt(WIDTH) + np.stack([self.place(t) for t in range(len(ids))])
        for n in range(1, READS + 1):
            x = self.think(self.look(x, x, f"encoder_l{n}_self"), f"encoder_l{n}_ffn")
        may = np.array(sorted({END} | {word for piece in set(ids) for word in self.may(piece)} if words is None else words))
        there, plus = self.full["decoder_Wemb"], self.plain["decoder_ff_logit_out_b"]
        cells, last, said = [np.zeros((1, WIDTH), "f4")] * SAYS, np.zeros((1, WIDTH), "f4"), []
        for t in range(int(2.5 * len(ids)) + 1):
            h = last * math.sqrt(WIDTH) + self.place(t)
            for n in range(1, SAYS + 1):
                name = f"decoder_l{n}"
                gate = 1 / (1 + np.exp(-(h @ self.full[f"{name}_rnn_Wf"].T + self.plain[f"{name}_rnn_bf"])))
                cells[n - 1] = gate * cells[n - 1] + (1 - gate) * (h @ self.full[f"{name}_rnn_W"].T)
                h = self.settle(h + np.maximum(cells[n - 1], 0), f"{name}_rnn_ffn")
                h = self.think(self.look(h, x, f"{name}_context"), f"{name}_ffn")
            score = (h @ there[may].T)[0] + plus[may]
            if near is not None:
                top = np.argsort(-score)[:8]
                near.update(int(may[i]) for i in top if score[i] > score[top[0]] - 5)
            best = int(may[score.argmax()])
            if best == END:
                break
            said.append(best)
            last = there[best][None]
        return self.joiner.decode(said)


def reach(folder, sentences):
    model, near = Model(folder), collections.Counter()
    for sentence in sentences:
        model.say(sentence, near)
    return near


def stand_in(piece, words=json.loads((Path(__file__).parent / "stand-ins.json").read_text())):
    out, at, most = "", 0, max(map(len, words))
    while at < len(piece):
        size = next((size for size in range(most, 0, -1) if piece[at : at + size] in words), 0)
        out += words[piece[at : at + size]] if size else piece[at]
        at += size or 1
    return out.strip("▁") and out


def kept(model, words):
    """The pieces to keep of either side, and for each of the first the ones of the second that may come of it."""
    source, target = pieces_pb2.ModelProto(), pieces_pb2.ModelProto()
    source.ParseFromString(model.source.read_bytes())
    target.ParseFromString(model.target.read_bytes())
    # (Not the marks that begin a poem and stand for what she can't read, where the piece is to be written.)
    letters = set("".join(model.cutter.normalize(letter) for letter in LETTERS)) - ({"~", "*"} if model.pair == BACK else set()) | {"▁"}
    # (Single letters are kept so that English can always be spelled.)
    english = lambda side: sorted(n for n, piece in enumerate(side.pieces) if piece.type == 1 and (n in words or re.fullmatch("▁?[A-Za-z0-9',.?!-]", piece.piece)))
    if model.pair == BACK:
        own = [n for n, piece in enumerate(target.pieces) if piece.type == 1 and set(piece.piece) <= letters]
        # A word she lacks may still be thought of, and is then written as the nearest one she has.
        stands = {n: text for n, piece in enumerate(target.pieces) if piece.type == 1 and n not in set(own) and (text := stand_in(piece.piece)) and set(text) <= letters}
        for n, text in stands.items():
            target.pieces[n].piece = text
        model.stands = stands
        return source, target, [END, UNKNOWN] + english(source), [END] + own + list(stands), []
    alone = {piece.piece for piece in source.pieces if piece.type == 1 and len(piece.piece) == 1}
    spelled = {f"<0x{byte:02X}>" for letter in letters - alone for byte in letter.encode()}
    here = [END, UNKNOWN] + [n for n, piece in enumerate(source.pieces) if piece.type == 1 and set(piece.piece) <= letters or piece.piece in spelled]
    there = [END] + english(target)
    new = {n: i for i, n in enumerate(there)}
    return source, target, here, there, [sorted(new[n] for n in model.may(piece) if n in new) for piece in here]


def cut(model, words):
    source, target, here, there, lists = kept(model, words)
    parts, data = [], []

    def put(name, numbers, by=0.0):
        numbers = np.ascontiguousarray(numbers)
        rows, wide = (1, numbers.size) if numbers.ndim == 1 else numbers.shape
        parts.append([name, rows, wide, by])
        data.append(numbers.tobytes())

    def turned(name, old, part, sideways=False):
        numbers, by = model.bytes[f"{old}_W{part}"]
        put(f"{name}.w", numbers.T if sideways else numbers, by)
        if f"{old}_b{part}" in model.plain:
            put(f"{name}.b", model.plain[f"{old}_b{part}"])

    def settled(name, old):
        put(f"{name}.scale", model.plain[f"{old}_ln_scale"])
        put(f"{name}.shift", model.plain[f"{old}_ln_bias"])

    def looks(name, old):
        for part in "qkvo":
            turned(f"{name}.{part}", old, part)
        settled(name, f"{old}_Wo")

    def thinks(name, old):
        turned(f"{name}.on", old, "1")
        turned(f"{name}.back", old, "2", sideways=True)
        settled(name, f"{old}_ffn")

    for name, old, pieces in (("here", "encoder", here), ("there", "decoder", there)):
        numbers, by = model.bytes[f"{old}_Wemb"]
        put(name, numbers[pieces], by)
    put("last", model.plain["decoder_ff_logit_out_b"][there])
    for n in range(1, READS + 1):
        looks(f"read{n}.own", f"encoder_l{n}_self")
        thinks(f"read{n}.think", f"encoder_l{n}_ffn")
    for n in range(1, SAYS + 1):
        old = f"decoder_l{n}"
        turned(f"say{n}.cell", f"{old}_rnn", "")
        turned(f"say{n}.gate", f"{old}_rnn", "f")
        settled(f"say{n}.own", f"{old}_rnn_ffn")
        looks(f"say{n}.over", f"{old}_context")
        thinks(f"say{n}.think", f"{old}_ffn")
    if lists:
        flat = np.array([word for words_ in lists for word in words_], "<u2")
        put("starts", np.cumsum([0] + [len(words_) for words_ in lists]).astype("<u4"))
        put("words", np.concatenate([flat, np.zeros(len(flat) % 2, "<u2")]).view("<u4"))
    about = {
        "from": [source.pieces[n].piece for n in here],
        "likely": [round(source.pieces[n].score, 3) for n in here],
        "to": ["" if n == END else target.pieces[n].piece for n in there], "own": len(there) - len(model.stands),
        "width": WIDTH, "heads": HEADS, "inner": INNER, "reads": READS, "says": SAYS, "parts": parts,
    }
    text = json.dumps(about, ensure_ascii=False, separators=(",", ":")).encode()
    print(len(here), "pieces read,", len(there), "written,", sum(map(len, lists)), "ways between them")
    return b"TRANSLAT" + struct.pack("<I", len(text)) + text + b"".join(data)


if __name__ == "__main__":
    job, folder, given, out = sys.argv[1:]
    if job == "reach":
        sentences = json.loads(Path(given).read_text())
        with Pool(6) as pool:
            near = sum(pool.starmap(reach, [(folder, sentences[n::6]) for n in range(6)]), collections.Counter())
        Path(out).write_text(json.dumps(near))
    elif job == "cut":
        whole = cut(Model(folder), {int(n) for path in given.split(",") for n in json.loads(Path(path).read_text())})
        Path(out).write_bytes(gzip.compress(whole, 9, mtime=0))
        print(f"{len(whole) / 1e6:.1f} MB, {Path(out).stat().st_size / 1e6:.1f} MB packed")
    else:
        model = Model(folder)
        Path(out).write_text(json.dumps([[line, model.say(line)] for line in json.loads(Path(given).read_text())], ensure_ascii=False))
