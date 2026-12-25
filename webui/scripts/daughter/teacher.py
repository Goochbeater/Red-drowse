"""The larger models that the page's small translators learn from. They run on a Mac with mlx-lm, and take up to 9 GB.

    python teacher.py lines <work> <tatoeba>   what people say to a poet, put into Daughter's characters: lines.jsonl
    python teacher.py phrases <work> [many]    the phrases Daughter says most, in English: phrases.jsonl
    python teacher.py verses <work> [many]     whole verses of Daughter's, and those lines, in English: verses-en.jsonl, lines-en.jsonl

The first two are Qwen3-8B's work and are for interpreter.py. The third is Hy-MT3 7B's and is for student.py: it is given a verse whole,
since who speaks, and to whom, is often said by another line. Both models are under the Apache License 2.0. `work` is a folder that
all of these share, with verses.jsonl in it (verses.mjs) for the second and the third; `tatoeba` is Tatoeba's list of English sentences,
eng_sentences.tsv.bz2 (CC BY 2.0 FR), from https://downloads.tatoeba.org/exports/per_language/eng/. Each goes on from where it left
off."""
import bz2
import collections
import heapq
import json
import math
import random
import re
import sys
from pathlib import Path

LETTERS = json.loads(re.search(r'VOCABULARY = ("(?:[^"\\]|\\.)*")', (Path(__file__).parents[2] / "src/hosted/daughter/mind/letters.ts").read_text()).group(1))
MARK = "\u241f"
# (Each at the revision that taught ours.)
QWEN = "mlx-community/Qwen3-8B-4bit-DWQ-053125", "2531aca82330ae307f3620ab874ea60400340aa6"
HUNYUAN = "Xylolabs/Hy-MT3-7B-MLX-4bit", "6fee7f62d4a4104b25d6c384170711b7f00ef96c"


class Teacher:
    """A model that answers many prompts of one shape. What they all begin with is read once, and those of a length go together, so that
    nothing is padded. `talk` is the conversation, with MARK where they differ."""

    def __init__(self, name, talk, ends, **template):
        import mlx.core as mx
        from mlx_lm import load
        from mlx_lm.models.cache import make_prompt_cache

        self.mx, (self.model, self.tokens) = mx, load(name[0], revision=name[1])
        self.ends = [self.tokens.encode(end, add_special_tokens=False)[0] if isinstance(end, str) else end for end in ends]
        before, self.after = self.tokens.apply_chat_template(talk, tokenize=False, add_generation_prompt=True, **template).split(MARK)
        ids = self.tokens.encode(before, add_special_tokens=False)
        self.long, cache = len(ids), make_prompt_cache(self.model)
        self.model(mx.array([ids]), cache=cache)
        self.held = [(c.keys[..., : c.offset, :], c.values[..., : c.offset, :]) for c in cache]
        mx.eval(self.held)

    def batch(self, ids, limit, bar):
        from mlx_lm.models.cache import KVCache

        mx, cache = self.mx, []
        for k, v in self.held:
            c = KVCache()
            c.keys, c.values, c.offset = mx.broadcast_to(k, (len(ids), *k.shape[1:])), mx.broadcast_to(v, (len(ids), *v.shape[1:])), self.long
            cache.append(c)
        said, done, y = [], mx.zeros(len(ids), dtype=mx.bool_), mx.array(ids)
        for _ in range(limit):
            score = self.model(y, cache=cache)[:, -1]
            y = mx.where(done, self.ends[0], mx.argmax(score if bar is None else score + bar, -1))
            for end in self.ends:
                done = done | (y == end)
            mx.async_eval(y, done)
            said.append(y)
            y = y[:, None]
            if len(said) % 5 == 0 and mx.all(done).item():
                break
        return mx.stack(said, 1).tolist()

    def answers(self, prompts, batch, limit, bar=None):
        """(which prompt, its answer), as they are done."""
        groups = collections.defaultdict(list)
        for i, prompt in enumerate(prompts):
            ids = self.tokens.encode(prompt + self.after, add_special_tokens=False)
            groups[len(ids)].append((i, ids))
        jobs = [group[k : k + batch] for _, group in sorted(groups.items()) for k in range(0, len(group), batch)]
        random.Random(3).shuffle(jobs)
        for job in jobs:
            for (i, _), said in zip(job, self.batch([ids for _, ids in job], limit, bar)):
                yield i, self.tokens.decode(said[: next((n for n, x in enumerate(said) if x in self.ends), len(said))]).strip()

    def only(self, letters):
        """A bar to every piece with something else in it."""
        may = lambda text: bool(text) and set(text) <= letters
        bar = [0.0 if n in self.ends or n < len(self.tokens) and may(self.tokens.decode([n])) else float("-inf") for n in range(self.model.model.embed_tokens.weight.shape[0])]
        return self.mx.array(bar)


def qwen(system, shots):
    talk = [{"role": "system", "content": system}]
    for asked, answer in shots:
        talk += [{"role": "user", "content": asked}, {"role": "assistant", "content": answer}]
    return Teacher(QWEN, talk + [{"role": "user", "content": MARK}], ["<|im_end|>"], enable_thinking=False)


def rows(path):
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def everyday(path):
    """Short English sentences of common words, that someone may say to someone."""
    word, fit = re.compile(r"[a-z']+"), []
    for line in bz2.open(path, "rt", encoding="utf-8"):
        text = line.rstrip("\n").split("\t")[2]
        if not 4 <= len(text) <= 48 or not re.fullmatch(r"[A-Za-z',.?! ]+[.?!]", text) or re.search(r"[.?!] ", text):
            continue
        words = text[:-1].split()
        # (A capital within it is a name.)
        if len(words) <= 9 and not any(w[0].isupper() and w.split("'")[0].strip(",") != "I" for w in words[1:]):
            fit.append(text)
    count = collections.Counter(w for text in fit for w in set(word.findall(text.lower())))
    common = {w for w, _ in count.most_common(1500)} - {"tom", "mary", "john", "tom's", "sami", "ziri", "layla", "yanni", "boston", "french", "german", "australia", "muslim", "islam", "algeria", "kabyle", "berber", "esperanto"}
    seen, near, rest = set(), [], []
    for text in fit:
        words = word.findall(text.lower())
        if " ".join(words) in seen or not all(w in common for w in words):
            continue
        seen.add(" ".join(words))
        spoken = any(w in ("you", "i", "we", "me", "your", "my", "you're", "i'm") for w in words)
        if any(w in POEMS for w in words) or spoken and text.endswith("?"):
            near.append(text)
        elif spoken:
            rest.append(text)
    order = random.Random(3)
    order.shuffle(near)
    order.shuffle(rest)
    return near[:15000] + rest[:7000]


POEMS = set("moon star stars dream dreams flower flowers wind rain snow river sea mountain spring summer autumn winter night dawn dusk lonely sad happy love heart soul poem poems poetry song sing silence dark light sleep wake remember forget name hand eyes tears home mother father daughter child sister brother friend bird cat lamp letter tea wine bridge door window shadow cloud sky world time year yesterday tomorrow tonight today who where when why how miss hello goodbye thank sorry beautiful quiet cold warm far near alone".split())
TOPICS = "greetings; goodbyes; who she is; her name; her age; her dreams; sleep; waking up; loneliness; friendship; falling in love; a broken heart; missing someone; her mother; her father; her sister; brothers; being a child; growing up; growing old; the moon; stars; the night; dawn; rain; snow; wind; clouds; spring; summer; autumn; winter; flowers; trees; leaves; birds; cats; fireflies; rivers; the sea; mountains; bridges; roads; boats; home; doors and windows; a lamp; letters; tea; wine; food; clothes; colours; music; singing; silence; poems; writing; words; names; memory; forgetting; the past; the future; time; years; yesterday; today; tomorrow; tonight; waiting; leaving; coming back; getting lost; being afraid; being happy; being sad; crying; laughing; being tired; being sick; death; ghosts; heaven; luck; money; work; school; the city; the village; travelling; the world; the sky; the sun; fire; stones; hands; eyes; hair; the heart; the soul; secrets; promises; saying sorry; thanks; asking for a poem; asking for a song; asking what she sees; asking what she feels; asking what she thinks; asking if she is real; asking if she is alive; asking who made her; asking if she is a machine; asking if she is lonely; asking about love; asking about her tree; asking for advice; good night; good morning; happy birthday; new year; compliments; jokes; silly questions; the weather today; what I did today; how I feel today; something I lost; someone who died; a wedding; a journey; an old friend; a stranger; a dream I had; nothing at all; endings; beginnings".split("; ")
VISITORS = "You write what visitors say. Given a topic, write 14 different short things (2 to 9 words each) that an ordinary visitor might type to a shy little poet who lives in a tree: questions, greetings, confessions, requests. Plain everyday English, no names. One to a line, no numbers."
TRAINS = "Have you ever seen a train?\nMy train was late today.\nI like watching trains go by.\nWhere would you go?\nI wave at trains sometimes.\nDo trains scare you?\nTake me far away.\nI fell asleep on the train.\nIs there a train to the moon?\nThe station was empty.\nI said goodbye there.\nWho are you waiting for?\nThe last train has gone.\nCome with me."
INTO = "Translate the user's English into one short, natural line of Traditional Chinese, as someone would say it softly to a friend. Close to the words, simple, nothing added. If a word has no simple equivalent, say the nearest simple thing. Reply with the Chinese only."
INTO_SHOTS = [("Where are you tonight?", "今夜你在哪裏？"), ("I miss you.", "我想你。"), ("Do you remember my name?", "你還記得我的名字嗎？"), ("The flowers are falling.", "花落了。"), ("Hello!", "你好！")]
OUT = "Translate the user's line of Chinese verse into plain English, as a careful translator of poems would: short, simple, natural, close to the words, nothing added, no final full stop. The lines are often fragments. Reply with the English only."
OUT_SHOTS = [("我也愛你", "I love you too"), ("一年一年", "Year after year"), ("聽見了", "I heard"), ("月兒", "Little moon"), ("我唱你的名字，你也唱我", "I sing your name, and you sing me")]


def visitors():
    """What Qwen3-8B thinks that people may say."""
    asker, said = qwen(VISITORS, [("trains", TRAINS)]), {}
    for i, answer in asker.answers([f"{topic}{how}" for topic in TOPICS for how in ("", ", in questions", ", in very few words", ", said sadly")], 48, 170):
        said[i] = [line.strip(' -•"') for line in answer.split("\n")]
    return list(dict.fromkeys(line for i in sorted(said) for line in said[i] if re.fullmatch(r"[A-Za-z',.?! ]{2,60}", line) and len(line.split()) <= 10))


def lines(work, tatoeba):
    own = work / "visitors.json"
    if not own.exists():
        own.write_text(json.dumps(visitors(), ensure_ascii=False))
    have, teacher = {row["en"] for row in rows(work / "lines.jsonl")}, qwen(INTO, INTO_SHOTS)
    todo = [line for line in dict.fromkeys(json.loads(own.read_text()) + everyday(tatoeba)) if line not in have]
    tell = Told(work / "lines.jsonl", len(todo))
    for i, answer in teacher.answers(todo, 48, 24, teacher.only(set(LETTERS) - set("~＊ \n"))):
        tell(dict(en=todo[i], zh=answer))


def phrases(work, many=40000):
    count = collections.Counter()
    for row in rows(work / "verses.jsonl"):
        for phrase in re.findall(r"[^。？！\n~]+[？！]?", row["verse"]):
            phrase = re.sub(r"^[ ，＊]+|[ ，＊]+$", "", re.sub(r" +", " ", phrase))
            if len(phrase) <= 26 and re.search(r"[\u3400-\u9fff]", phrase):
                count[phrase] += 1
    have = {row[0] for row in rows(work / "phrases.jsonl")}
    todo, teacher = [phrase for phrase, _ in count.most_common(many) if phrase not in have], qwen(OUT, OUT_SHOTS)
    tell = Told(work / "phrases.jsonl", len(todo))
    for i, answer in teacher.answers(todo, 48, 40):
        tell([todo[i], answer, count[todo[i]]])


ABOUT = "[Background Information]\n{} {}. Chinese leaves out the subject; English does not. {}Use commas and full stops, no dashes. {}\n\nPlease translate the following text into English, taking the provided background information into consideration.\n\n[Source Text]\n{}"
VERSE = ("Part of a poem to someone loved and missed, by a very small language model.", "Write natural, spoken English, as a poet would say it to that person. Never word for word",
         'Supply it from the other lines: 愛你 is "I love you", 還記得 is "I still remember". Say what each line says and nothing more, even when it is strange: add no endearments, no images and no explanations. ')
LINE = ("A line that someone says to a small poet.", "Write natural, spoken English, as that person would say it", "Say what the line says and nothing more. ")


def units(verse):
    """A verse in the lines it is read by, as the page has them: a sentence each, or what stands before a line break."""
    out, line = [], ""

    def put(line):
        line = line.strip(" ")
        if line and not re.search(r"[^\s。？！，~]", line):
            if out:
                out[-1] += line
        elif line:
            out.append(line)

    for letter in verse:
        if letter != "\n":
            line += letter
        if letter in "\n。？！":
            put(line)
            line = ""
    put(line)
    return out


def newest(all_, have, many):
    """Of the verses, those with the most in them that hasn't been translated, up to so many lines."""
    count, seen = collections.Counter(u for row in all_ for u in units(row["verse"])), {u for row in have for u in row.get("units", [])}
    done = {(row["zh"], row["verse"]) for row in have}
    left = [(row, own) for row in all_ if (row["zh"], row["verse"]) not in done and 0 < len(own := units(row["verse"])) <= 20]
    worth = lambda own: sum(math.log2(1 + count[u]) for u in set(own) if u not in seen) / len(own)
    heap, out, said = [(-worth(own), k) for k, (_, own) in enumerate(left)], [], 0
    heapq.heapify(heap)
    while heap and said < many:
        was, k = heapq.heappop(heap)
        now = -worth(left[k][1])
        if now > was + 1e-9 and heap and now > heap[0][0]:
            heapq.heappush(heap, (now, k))
            continue
        if now > -0.35:
            break
        out.append(left[k][0])
        said += len(left[k][1])
        seen.update(left[k][1])
    return out


def verses(work, many=60000):
    for name, about, todo in (("verses-en.jsonl", VERSE, None), ("lines-en.jsonl", LINE, rows(work / "lines.jsonl")[:16000])):
        have = rows(work / name)
        if todo is None:
            todo = newest(rows(work / "verses.jsonl"), have, many)
        else:
            done = {row["verse"] for row in have}
            todo = [dict(zh="", en=row["en"], verse=row["zh"]) for row in todo if row["zh"] not in done]
        own = [units(row["verse"]) for row in todo]
        # (Where the prompts differ is after "no dashes. ".)
        before, after = ABOUT.format(*about, MARK, "").split(MARK)
        teacher = Teacher(HUNYUAN, [{"role": "user", "content": before + MARK}], [127960, 127967])
        prompts = [(f"The poem answers this line: {row['zh']}" if row["zh"] else "") + after + "\n".join(f"{n + 1}. {u}" for n, u in enumerate(u_)) for row, u_ in zip(todo, own)]
        tell, wide = Told(work / name, len(todo)), max((len(u_) for u_ in own), default=0) * 14 + max((len(row["verse"]) for row in todo), default=0) + 8
        for i, answer in teacher.answers(prompts, 48, wide):
            said = [re.sub(r"^\s*\d+\s*\.\s*", "", line).strip() for line in answer.split("\n") if line.strip()]
            said = [re.sub(r"\s*[—–]+\s*", ", ", line).strip(" ,").replace("’", "'").replace("“", '"').replace("”", '"').replace("…", "...") for line in said]
            whole = len(said) == len(own[i]) and not any(not line or re.search(r"[\u3400-\u9fff\u3000-\u303f\uff00-\uffef\[\]]", line) or len(line) > 14 + 9 * len(u) for line, u in zip(said, own[i]))
            tell(dict(zh=todo[i]["zh"], en=todo[i]["en"], verse=todo[i]["verse"], **(dict(units=own[i], lines=said) if whole else dict(raw=answer))))


class Told:
    """Writes each row down as it comes, and says now and then how far along it is."""

    def __init__(self, path, many):
        self.file, self.many, self.n = path.open("a"), many, 0
        print(many, "to do", flush=True)

    def __call__(self, row):
        self.file.write(json.dumps(row, ensure_ascii=False) + "\n")
        self.n += 1
        if self.n % 500 == 0 or self.n == self.many:
            self.file.flush()
            print(f"{self.n} of {self.many}: {json.dumps(row, ensure_ascii=False)[:160]}", flush=True)


if __name__ == "__main__":
    what, work, *more = sys.argv[1:]
    if what == "lines":
        lines(Path(work), more[0])
    else:
        {"phrases": phrases, "verses": verses}[what](Path(work), *map(int, more))
