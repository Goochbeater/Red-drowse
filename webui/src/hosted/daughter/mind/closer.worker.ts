// The larger translator on a thread of its own: it is fetched once, kept in this browser in a folder of its own, and run on the
// graphics card, which one page of Drowse holds at a time.
import { sha256 } from "@noble/hashes/sha2.js";
import { initMelatonin } from "@stdlogits/melatonin";
import { GpuRuntimeOwnership } from "../../runtime/ownership";
import { Closer } from "./closer";

/** Hy-MT2 1.8B (Tencent, Apache 2.0) in four bits, as Unsloth publishes it. */
const SOURCE = "https://huggingface.co/unsloth/Hy-MT2-1.8B-GGUF/resolve/0378cc2780f462f0fd397d0cdd244d2f769de40e/Hy-MT2-1.8B-Q4_0.gguf";
const ALL = 1_079_997_408, DIGEST = "5458acf22435287fb9aa7a5bf6cc041806df15d54cea020cbad25ac95e2d8a21";
const FOLDER = "daughter", FILE = "hy-mt2.gguf", WHOLE = "hy-mt2.whole", LOCK = "daughter-translator", CHUNK = 4 << 20;

export type State = "none" | "part" | "here" | "fetching" | "opening" | "ready";
/** What went wrong: no room in this browser, no connection, a file that isn't the one it should be, a browser that can't run it,
 * or another page of Drowse that is fetching it or has the graphics card. */
export type Why = "room" | "network" | "broken" | "graphics" | "elsewhere" | "taken";
export type Asked = { do: "look" | "fetch" | "stop" | "open" | "close" | "forget" } | { do: "verse"; n: number; lines: string[] };
export type Told = { state: State; got: number; all: number; why: Why | null; able: boolean } | { n: number; lines: string[] | null };

let state: State = "none", got = 0, able = false, fetching: AbortController | null = null, it: Closer | null = null, busy = false;
/** How often it was put away: what was begun before then has no say after. And what is still going on: its coming, its opening, its
 * removal, and the ones that were put away in the middle of a verse, which can't be let go of until that has broken off. */
let turn = 0, arriving: Promise<void> = Promise.resolve(), opening: Promise<void> = Promise.resolve(), going: Promise<void> = Promise.resolve();
const left: Closer[] = [], verses: { n: number; lines: string[] }[] = [];
const card = new GpuRuntimeOwnership({ onTakeoverRequest: () => { close(); tell("here", "taken"); return true; } });

function tell(next: State, why: Why | null = null) { state = next; postMessage({ state, got, all: ALL, why, able } satisfies Told); }
/** A file held for writing in place, as only a worker may; the page's own types leave it out. */
interface Held { read(into: Uint8Array, from: { at: number }): number; write(what: Uint8Array, to: { at: number }): number; getSize(): number; truncate(size: number): void; flush(): void; close(): void }
const hold = async (place: FileSystemDirectoryHandle, name: string) => ((await place.getFileHandle(name, { create: true })) as FileSystemFileHandle & { createSyncAccessHandle(): Promise<Held> }).createSyncAccessHandle();
const folder = async () => (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true });
const kept = async (name: string) => { try { return await (await (await folder()).getFileHandle(name)).getFile(); } catch { return null; } };

async function look() {
  able ||= !!(await navigator.gpu?.requestAdapter().catch(() => null));
  got = (await kept(FILE))?.size ?? 0;
  tell(got === ALL && (await kept(WHOLE)) ? "here" : got ? "part" : "none");
}

/** Fetch what is still missing of it. What has arrived stays if that is broken off, and is gone on from. */
async function fetchRest(signal: AbortSignal) {
  const { quota = 0, usage = 0 } = await navigator.storage.estimate(), place = await folder(), handle = await hold(place, FILE);
  try {
    got = handle.getSize();
    if (got > ALL) { handle.truncate(0); got = 0; }
    if (quota - usage < ALL - got + (64 << 20)) return "room";
    const hash = sha256.create(), chunk = new Uint8Array(CHUNK);
    for (let at = 0; at < got;) { const n = handle.read(chunk.subarray(0, Math.min(CHUNK, got - at)), { at }); hash.update(chunk.subarray(0, n)); at += n; signal.throwIfAborted(); }
    let told = 0, safe = got;
    while (got < ALL) {
      const response = await fetch(SOURCE, { headers: got ? { Range: `bytes=${got}-` } : {}, credentials: "omit", cache: "no-store", signal });
      if (!response.ok || !response.body || got && response.status !== 206) return "network";
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        handle.write(value, { at: got });
        hash.update(value);
        got += value.length;
        if (got - safe > 32 << 20) { handle.flush(); safe = got; }
        // (What pours in faster than it can be written leaves no gap for a word from the page, so one is made.)
        if (performance.now() - told > 120) { tell("fetching"); await new Promise((on) => setTimeout(on)); told = performance.now(); }
      }
    }
    handle.flush();
    if (Array.from(hash.digest(), (byte) => byte.toString(16).padStart(2, "0")).join("") !== DIGEST) { handle.truncate(0); got = 0; return "broken"; }
  } finally { handle.close(); }
  const mark = await hold(place, WHOLE);
  mark.write(new TextEncoder().encode(DIGEST), { at: 0 });
  mark.close();
  return null;
}
async function get() {
  const { signal } = (fetching = new AbortController());
  tell("fetching");
  try {
    await going;
    const why = await navigator.locks.request(LOCK, { ifAvailable: true }, async (lock) => (lock ? fetchRest(signal) : "elsewhere" as const));
    fetching = null;
    // (The page asks for it to be opened, if it is still wanted.)
    if (why) tell(got ? "part" : "none", why); else tell("here");
  } catch (error) {
    fetching = null;
    const full = error instanceof DOMException && error.name === "QuotaExceededError";
    tell(got ? "part" : "none", signal.aborted ? null : full ? "room" : "network");
  }
}

function close() {
  turn += 1;
  if (it) { if (busy) left.push(it); else it.free(); }
  it = null;
  for (const { n } of verses.splice(0)) postMessage({ n, lines: null } satisfies Told);
}
async function open(own: number) {
  if (it || own !== turn) return;
  const file = await kept(FILE);
  if (own !== turn) return;
  if (!file) return look();
  let made: Closer | null = null;
  try {
    if (!(await card.acquire())) { got = ALL; tell("here", "taken"); return; }
    made = await Closer.open(file, await initMelatonin(), (part) => { if (own !== turn) return; got = Math.round(part * ALL); tell("opening"); });
    // Some browsers' graphics work comes out wrong without a word: it has to know one thing first.
    const knows = own === turn && /love you/i.test((await made.english(["我愛你。"], () => own !== turn))?.join(" ") ?? "");
    if (own === turn && !knows) throw new Error("It can't be run here");
    if (own !== turn) { made.free(); return; }
    got = ALL;
    it = made;
    tell("ready");
  } catch {
    made?.free();
    if (own === turn) { got = ALL; card.release(); tell("here", "graphics"); }
  }
}

/** The verse that was asked for last comes first: it is what is being looked at. */
async function say() {
  if (busy) return;
  busy = true;
  for (let one = verses.pop(); one; one = verses.pop()) {
    const own = it, stopped = () => it !== own;
    let lines: string[] | null = null;
    try {
      lines = (await own?.english(one.lines, stopped)) ?? null;
      // (Where it ran some of them together, it reads them one at a time.)
      if (own && lines && lines.length !== one.lines.length) for (lines = []; lines && lines.length < one.lines.length;) { const read: string[] | null = await own.english([one.lines[lines.length]], stopped); lines = read?.length ? [...lines, read.join(" ")] : null; }
    } catch { if (it === own) { close(); card.release(); tell("here", "graphics"); } }
    postMessage({ n: one.n, lines } satisfies Told);
  }
  busy = false;
  for (const one of left.splice(0)) one.free();
}

addEventListener("message", async ({ data }: MessageEvent<Asked>) => {
  if (data.do === "verse") {
    if (!it) { postMessage({ n: data.n, lines: null } satisfies Told); return; }
    verses.push({ n: data.n, lines: data.lines });
    while (verses.length > 6) postMessage({ n: verses.shift()!.n, lines: null } satisfies Told);
    void say();
  } else if (data.do === "look") await look();
  else if (data.do === "fetch") { if (!fetching) arriving = get(); }
  else if (data.do === "stop") fetching?.abort();
  else if (data.do === "open") {
    const own = turn;
    if (!it) { got = 0; tell("opening"); }
    opening = opening.then(() => open(own));
  }
  else if (data.do === "close") { close(); card.release(); if (state === "ready" || state === "opening") { got = ALL; tell("here"); } }
  else {
    fetching?.abort();
    close();
    card.release();
    // (A file that is being read or written can't be taken away.)
    going = Promise.all([arriving, opening]).then(async () => {
      const place = await folder();
      for (const name of [WHOLE, FILE]) await place.removeEntry(name).catch(() => {});
    });
    await arriving;
    got = 0;
    tell("none");
  }
});
