// What a visitor wrote in English, in the 384 characters that Daughter has. What people often write was put into them by hand
// (data/heard.json). For the rest, much of which can't be said in those word for word, several wordings are thought of, and the one that is
// kept is the one that turns back into the same English most readily.
import HEARD from "../data/heard.json";
import type { Interpreter } from "./interpreter";
import { LETTERS } from "./letters";
import type { Translator } from "./translator";

/** `into` writes Daughter's characters; `back` turns them into English again. */
interface Ears { small: Interpreter; into: Translator | null; back: Translator | null }
/** What it came to, and where that says something else than was meant, what it says. */
export interface Heard { text: string; reads: string | null }

/** How many wordings each way of thinking gives, and how much its own liking for a wording counts beside the way back. */
const WAYS = 6, LIKING = 0.5;
/** Below this, the way back differs from what was written by more than its manner. */
const NEAR = -1.2;
/** What is plainly a question, though its mark was left off. */
const ASKS = /^(?:(?:do|does|did|are|is|am|was|were|has|have|will|would|can|could|shall|should|may) (?:i|you|he|she|it|we|they|the|my|your|his|her|our|their|this|that|these|those|there|anyone|someone)\b|(?:who|whose|why)\b|(?:what|where|when|how)(?:['’]s| (?:is|are|am|was|were|do|does|did|will|would|can|could|shall|should|has|have|many|much|long|old|far))\b)/i;
const hers = (text: string) => text.replaceAll(",", "，").replaceAll("?", "？").replaceAll("!", "！").replace(/[.\s]+/g, "").replace(/。+$/, "");
const ended = (text: string) => (/[？！]$/.test(text) ? text : `${text}。`);
/** A line as the way back would write it: I'm, don't, it's, and with nothing called out. */
const spoken = (line: string) => line.replace(/\bI am(?= \w)/g, "I'm").replace(/\b(you|we|they) are(?= \w)/gi, "$1're").replace(/\b(it|he|she|that|there|here|what|who|where) is(?= (?!it\b|he\b|she\b)\w)/gi, "$1's")
  .replace(/\b(I|you|he|she|it|we|they) will(?= (?!not\b)\w)/gi, "$1'll").replace(/\b(I|you|we|they) have(?= (?:been|gone|come|seen|heard|had|already|never|always|just|\w+ed)\b)/gi, "$1've")
  .replace(/\b(do|does|did|is|are|was|were|has|have|had|would|could|should) not\b/gi, "$1n't").replace(/\bcan ?not\b/gi, "can't").replace(/\bwill not\b/gi, "won't").replace(/!+$/, ".");

interface Sentence { text: string; near: number; /** What it says, where that is known to be something else. */ reads?: string }

const SHORT: Record<string, string> = { im: "i am", ive: "i have", ill: "i will", id: "i would", youre: "you are", its: "it is", thats: "that is", whats: "what is", wheres: "where is", whos: "who is", hows: "how is", whens: "when is", theres: "there is", lets: "let us", dont: "do not", doesnt: "does not", didnt: "did not", cant: "can not", cannot: "can not", couldnt: "could not", wont: "will not", isnt: "is not", wasnt: "was not", arent: "are not", gonna: "going to", wanna: "want to", gotta: "got to", u: "you", ur: "your", r: "are", ya: "you", pls: "please", plz: "please", thx: "thanks", ty: "thank you", gn: "good night", gm: "good morning", favourite: "favorite", colour: "color", mum: "mom", tonite: "tonight" };
/** A line as the table has it: in small letters, nothing drawn together, and no marks. */
const plainly = (line: string) => line.toLowerCase().replaceAll("’", "'").replace(/\bcan't\b/g, "can not").replace(/\bwon't\b/g, "will not").replace(/n't\b/g, " not").replace(/\blet's\b/g, "let us").replace(/'s\b/g, " is").replace(/'m\b/g, " am").replace(/'re\b/g, " are").replace(/'ll\b/g, " will").replace(/'ve\b/g, " have")
  .replace(/[^a-z0-9]+/g, " ").trim().split(" ").map((word) => SHORT[word] ?? word).join(" ");
const table = new Map(Object.entries(HEARD as unknown as Record<string, string | [text: string, reads: string]>).flatMap(([lines, to]) => lines.split("|").map((line): [string, Sentence] => { const [text, reads] = Array.isArray(to) ? to : [to]; return [plainly(line), { text, near: 0, ...(reads ? { reads } : {}) }]; })));
/** What was put into its characters by hand, if this line was: with or without a "please", and Daughter's name. */
function byHand(line: string): Sentence | undefined {
  const all = plainly(line), bare = all.replace(/^(?:dear )?daughter (?=.)| (?:dear )?daughter$/, ""), one = [bare, bare.replace(/^(?:oh|ah|well|so|and|but|then|please|hey|hi|hello) (?=.)/, "")].flatMap((words) => [words, words.replace(/ (?:please|then|now|dear|little one)$/, "")]).map((words) => table.get(words)).find(Boolean);
  return one && bare !== all ? { ...one, text: one.text.replace(/[。？！]$/, "，女兒$&") } : one;
}
/** The same for a line whose parts were, each by itself. */
function inParts(line: string): Sentence | undefined {
  const parts = line.split(/,\s*/).filter((part) => /[a-z0-9]/i.test(part)), found = parts.map(byHand);
  if (parts.length < 2 || !found.every(Boolean)) return undefined;
  const all = (found as Sentence[]).filter((one, n) => one.text !== found[n - 1]?.text);
  return { text: all.map(({ text }) => text).join(""), near: 0, ...(all.some(({ reads }) => reads) ? { reads: all.map(({ reads }, n) => reads ?? parts[n]).join(" ") } : {}) };
}

function sentence(line: string, { small, into, back }: Ears): Sentence {
  const kept = byHand(line) ?? inParts(line);
  if (kept) return kept;
  const plain = hers(small.chinese(line).map((id) => LETTERS[id]).join(""));
  if (!into) return { text: plain && ended(plain), near: 0 };
  const as = line.charAt(0).toUpperCase() + line.slice(1) + (/[.?!]$/.test(line) ? "" : ASKS.test(line) ? "?" : "."), found = new Map<string, number>();
  for (const bare of [true, false]) for (const { text, score } of into.all(as, WAYS, bare)) { const one = hers(text); if (one) found.set(one, Math.max(found.get(one) ?? -Infinity, score)); }
  if (plain && !found.has(plain)) found.set(plain, into.fits(plain.replaceAll("，", ",").replaceAll("？", "?").replaceAll("！", "!"), [as])[0]);
  const texts = Array.from(found.keys()), fits = back ? back.fits(spoken(as), texts.map((text) => ended(text.replaceAll("！", "")))) : texts.map(() => 0);
  let best = 0;
  texts.forEach((text, i) => { if (fits[i] + LIKING * found.get(text)! > fits[best] + LIKING * found.get(texts[best])!) best = i; });
  return texts.length ? { text: ended(texts[best]), near: fits[best] } : { text: "", near: 0 };
}

/** `known` keeps the sentences that have been heard already: a line is heard again each time the hand rests. */
export function listen(text: string, ears: Ears, known: Map<string, Sentence>): Heard {
  const said = (text.match(/[^.?!\n]+[.?!]*/g) ?? []).map((line) => line.trim()).filter((line) => /[a-z0-9]/i.test(line)).map((line) => { const one = known.get(line) ?? sentence(line, ears); known.set(line, one); return one; }).filter((one) => one.text), { back } = ears;
  const far = said.some(({ reads }) => reads) || (back && ears.into && said.some(({ near }) => near < NEAR));
  return { text: said.map((one) => one.text).join(""), reads: far ? said.map((one) => one.reads ?? back?.say(ended(one.text.replaceAll("！", "")), 4).text ?? "").filter(Boolean).join(" ") : null };
}
