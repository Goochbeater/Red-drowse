// Daughter on a thread of its own, so that whatever it is asked never holds up the page.
import { BLOSSOMS, BYTES, Mind } from "./mind";
import { twice } from "./twice";
import { read, reply, traced, ways, type Asked, type Ribbon } from "./writer";

export type Question =
  | { kind: "open"; url: string }
  | { kind: "leaf"; url: string }
  | ({ kind: "reply" } & Asked)
  | { kind: "traced"; after: number[]; said: number[]; ribbons?: Ribbon[] }
  | { kind: "read"; ids: number[]; at: number; ribbons?: Ribbon[] }
  | ({ kind: "ways"; count: number; own: number } & Pick<Asked, "ids" | "wind" | "seed" | "ribbons">);

let mind: Mind | null = null, leafed = false;

async function open(url: string) {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Daughter's weights: ${response.status}`);
  const file = new Uint8Array(BYTES), reader = response.body.getReader();
  let at = 0;
  for (let told = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > BYTES) throw new Error("Daughter's weights are longer than they should be");
    file.set(value, at);
    at += value.length;
    if (at - told > BYTES / 120) { told = at; postMessage({ arrived: at / BYTES }); }
  }
  if (at !== BYTES) throw new Error("Daughter's weights did not arrive whole");
  mind = new Mind(file.buffer);
}

/** The neurons of its attention, which come after it. */
async function leaf(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Daughter's leaves: ${response.status}`);
  mind!.leaf(await response.arrayBuffer());
  leafed = true;
}

function answer(question: Exclude<Question, { kind: "open" | "leaf" }>) {
  if (!mind) throw new Error("Daughter isn't here yet");
  // (Without its leaves, whatever is tied to one is let go.)
  if (question.ribbons && !leafed) question.ribbons = question.ribbons.filter(({ n }) => n < BLOSSOMS);
  switch (question.kind) {
    case "reply": return reply(mind, question);
    case "traced": return traced(mind, question.after, question.said, question.ribbons);
    case "read": return read(mind, question.ids, question.at, question.ribbons);
    case "ways": return ways(mind, question, question.count, question.own);
  }
}

addEventListener("message", async ({ data: { n, question } }: MessageEvent<{ n: number; question: Question }>) => {
  try {
    postMessage({ n, answer: question.kind === "open" ? await twice(() => open(question.url)) : question.kind === "leaf" ? await twice(() => leaf(question.url)) : answer(question) });
  } catch (error) {
    postMessage({ n, failed: error instanceof Error ? error.message : String(error) });
  }
});
