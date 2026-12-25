// Daughter's neurons as the page knows them (scripts/daughter/neurons.mjs writes the catalog), by the numbers the engine has
// for them: layer 0's and then layer 1's, which are the tree's blossoms, and then those of its attention, which are its leaves.
import catalog from "./data/neurons.json";
import glossary from "./data/glossary.json";

export interface Neuron {
  /** The character it fires on most, which its blossom carries. */
  token: string;
  kind: number;
  /** What it fires on (for a leaf, what it carries forward), and what it makes likelier: in words, and the characters. */
  fires: string;
  writes: string;
  leans: string;
  /** How far its blossom opens: as far as its label is sure of where it fires. */
  open: number;
  /** How hard it can fire, and how many times that it can be pushed. */
  max: number;
  bears: number;
}
type Row = [token: string, kind: number, fires: string, writes: string, leans: string, sure: number, max: number, bears: number];
const made = ([token, kind, fires, writes, leans, sure, max, bears]: Row): Neuron => ({ token, kind, fires, writes, leans, open: 0.52 + 0.48 * Math.min(1, Math.max(0, (sure - 0.62) / 0.32)), max, bears });
const [blossoms, attended] = catalog as unknown as [Row[], [number, ...Row][]];
/** How many of them are blossoms. */
export const BLOSSOMS = blossoms.length;
export const neurons: readonly Neuron[] = blossoms.map(made);
/** The leaves, by number. (Not every place in a head has a neuron that could be told apart.) */
export const leaves: ReadonlyMap<number, Neuron> = new Map(attended.map(([n, ...row]) => [n, made(row)]));
export const neuron = (n: number) => neurons[n] ?? leaves.get(n);

/** A neuron's name as Neuron Lens has it, and its page there. */
const place = (n: number): [layer: number, name: string] => (n < BLOSSOMS ? [n >> 7, `n${n & 127}`] : [(n - BLOSSOMS) >> 8, `ov${n & 255}`]);
/** Where OpenAI lets anyone sample from Daughter. */
export const SAMPLER = "https://cdn.openai.com/ctf-cdn/daughter-poetry-sampler/ee89db84-2c67-4b71-8e74-06f09fb077b5/index.html";
export const named = (n: number) => `L${place(n).join("")}`;
export const pageOf = (n: number) => `https://neuron-lens.com/daughter/L${place(n).join("/")}`;

const entries = glossary as unknown as Record<string, [pinyin: string, word: string, meaning: string] | undefined>;
/** A character's pinyin, the one English word that stands for it, and what it means. */
export const gloss = (token: string) => entries[token === "\n" ? "⏎" : token];
const MARKS: Record<string, string> = { "。": "period", "，": "comma", 嗎: "is it?" };
/** The one English word for a character, for where it is read by itself. */
export const word = (token: string) => MARKS[token] ?? gloss(token)?.[1] ?? token;
/** Every character and mark there is an entry for. */
export const glossed = Object.keys(entries);

/** The words of more than one character that the labels take as examples. */
const WORDS: Record<string, string> = {
  沒有: "have not", 女兒: "daughter", 原來: "it turns out", 怎麼: "how", 什麼: "what", 歸來: "come back", 時候: "moment", 年年: "year after year", 來了: "has come", 花兒: "flowers", 青兒: "young green",
  知道: "know", 明年: "next year", 明日: "tomorrow", 來年: "the coming year", 去年: "last year", 梨花: "pear blossom", 煙中: "in the mist", 珠中: "in the pearl", 每年: "every year", 每時: "every hour",
  好像: "as if", 記得: "remember", 相思: "longing", 相逢: "meet", 相知: "know each other", 身邊: "beside one", 江邊: "riverside", 多久: "how long", 多早: "how early", 名字: "name", 這樣: "like this",
  每個字: "every word", 年字: "the word “year”", 來得及: "in time", 如初: "as at first", 如此: "like this", 依舊: "as before", 裡: "inside",
};
/** Those that only do a sentence's work go by their sound, as English writes of them. */
const SOUNDS = "的了嗎呢啦吧啊呀兮著地得之嘛麼們兒第與而";
const HAN = "\\p{Script=Han}", QUOTED = "'(?:[^']|(?<=\\p{L})'(?=\\p{L}))+'";
const englished = new Map<string, string>();
/** A label in English alone: each character in it goes by what the label says it means there, or by the glossary. */
export function english(label: string): string {
  const had = englished.get(label);
  if (had !== undefined) return had;
  const bare = (text: string) => text.replace(/^'|'$/g, "").replaceAll("'/'", "/");
  const line = label
    .replace(new RegExp(`[${HAN}]+(?:\\s*/\\s*[${HAN}]+)*\\s*\\((${QUOTED}(?:/${QUOTED})*)(?:,\\s*([^)]*))?\\)`, "gu"), (_, means: string, more?: string) => (more ? `${bare(means)} (${more})` : bare(means)))
    .replace(new RegExp(`[${HAN}]+(?:\\s*/\\s*[${HAN}]+)*\\s+(${QUOTED}(?:/${QUOTED})*)`, "gu"), (_, means: string) => bare(means))
    .replace(new RegExp(`[${HAN}]+`, "gu"), (run) => WORDS[run] ?? [...run].map((one) => { const [sound, word] = gloss(one) ?? ["", one]; return SOUNDS.includes(one) ? sound.split(" ")[0] : word; }).join(" "));
  // (Two characters may come to the same word, which is said once.)
  const once = (list: string) => [...new Set(list.split(", "))].join(", "), tidy = line.replace(/\(([^()]*)\)/g, (_, list: string) => `(${once(list)})`).replace(/: ([^()]*)$/, (_, list: string) => `: ${once(list)}`).replace(/ {2,}/g, " ");
  const said = tidy[0]?.toUpperCase() + tidy.slice(1);
  englished.set(label, said);
  return said;
}

/** A label without what stands in brackets, for where there is little room. */
export const short = (text: string) => text.replace(/\s*\([^)]*\)/g, "").replace(/\s+([,;.])/g, "$1").trim();
/** Write a label in as many lines as its style gives it: where it is longer than that, the last of its examples are left out. (A line may end
 * after a slash.) */
export const fitted = (text: string) => (node: HTMLElement) => {
  const write = () => {
    let left = text.replaceAll("/", "/\u200b");
    node.textContent = left;
    while (node.scrollHeight > node.clientHeight + 2 && /[,、][^,、]*$/.test(left)) node.textContent = left = left.replace(/[,、][^,、]*$/, "");
  };
  write();
  void document.fonts.ready.then(write);
  let wide = node.clientWidth;
  const watch = new ResizeObserver(() => { if (node.clientWidth !== wide) { wide = node.clientWidth; write(); } });
  watch.observe(node);
  return () => watch.disconnect();
};
/** A label with its straight quotation marks curled. */
export function curled(line: string) {
  let open = false;
  return line.replace(/'/g, (_, at: number) => {
    if (!open && !/[\p{Script=Latin}\d.]/u.test(line[at - 1] ?? "")) { open = true; return "‘"; }
    if (!/\p{Script=Latin}/u.test(line[at + 1] ?? "")) open = false;
    return "’";
  });
}
