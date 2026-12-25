// The translators on a thread of their own: the interpreter, which is small and speaks both ways, and Mozilla's two, one each
// way, which take longer to arrive and say better what a whole sentence means.
import { Interpreter } from "./interpreter";
import { listen } from "./listen";
import { Translator } from "./translator";
import { twice } from "./twice";

export type Said = { n: number; small: string } | { n: number; back: string } | { n: number; into: string } | { n: number; phrases: number[][] } | { n: number; sentences: string[] } | { n: number; chinese: string };
let small: Interpreter | null = null, back: Translator | null = null, into: Translator | null = null;
const heard: Parameters<typeof listen>[2] = new Map();
/** How many ways at once a sentence is tried in, and how long the last few took. */
let ways = 4, took = 0;

const whole = (url: string, packed: boolean) => twice(async () => {
  const response = await fetch(url, packed ? { priority: "low" } : {});
  if (!response.ok || !response.body) throw new Error(`The translator's weights: ${response.status}`);
  return (packed ? new Response(response.body.pipeThrough(new DecompressionStream("gzip"))) : response).arrayBuffer();
});
function sentence(text: string) {
  const from = performance.now(), said = back!.say(text, ways);
  // Where that is slow, it takes the likeliest word each time instead.
  took = took * 0.7 + (performance.now() - from) * 0.3;
  if (took > 90) ways = 1;
  return said;
}

addEventListener("message", async ({ data }: MessageEvent<Said>) => {
  const { n } = data;
  try {
    let answer: unknown = null;
    if ("small" in data) small = new Interpreter(await whole(data.small, false));
    else if ("back" in data) { back = new Translator(await whole(data.back, true)); heard.clear(); }
    else if ("into" in data) { into = new Translator(await whole(data.into, true)); heard.clear(); }
    else if ("phrases" in data) answer = data.phrases.map((ids) => small!.english(ids));
    else if ("sentences" in data) answer = data.sentences.map(sentence);
    else answer = listen(data.chinese, { small: small!, back, into }, heard);
    postMessage({ n, answer });
  } catch (error) {
    postMessage({ n, failed: error instanceof Error ? error.message : String(error) });
  }
});
