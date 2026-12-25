<script lang="ts">
  // A poem to be copied, as text or as a picture (picture.ts), kept, or sent. The picture is painted as soon as this is opened and again
  // with whatever changes in it, so that it is there when it is asked for: Safari lets a page copy only what a press asks for.
  import { untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { album } from "./album.svelte";
  import { clip, written } from "./copy";
  import { director, yields } from "./director.svelte";
  import { daughter } from "./mind/client.svelte";
  import { lined, worded } from "./lines";
  import { neurons } from "./neurons";
  import { picture, type Part } from "./picture";
  import { ribbons, talk } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { view } from "./view.svelte";

  /** What is on it: the English, unless the page has none either; where it is from; and all of the conversation or one line and its answer. */
  const english = $derived(album.english ?? tongue.english), address = $derived(album.address);
  let all = $state(false);

  const whole = $derived(talk.turns.filter(({ its }) => its.length)), turns = $derived(all && whole.length > 1 ? whole : whole.filter(({ you }) => you.id === view.shared).concat(whole.slice(-1)).slice(0, 1));
  const parts = $derived(turns.map(({ you, its }): Part => { const ids = its.flatMap((knot) => knot.ids), by = its.flatMap((knot) => knot.by ?? []), lines = english ? lined(ids, [], you.ids) : [], { words } = worded(ids, by, lines); return { you: you.ids, its: ids, by, asked: english && you.ids.length ? you.said ?? tongue.say(you.ids) : "", lines: lines.map((line, l) => ({ ids: line.flatMap((one) => one.ids), at: line.flatMap((one) => one.at), words: words.filter((word) => word.line === l) })) }; }));

  /** The pictures, the last over the one it takes the place of. */
  let shown = $state.raw<{ url: string; n: number }[]>([]), file = $state.raw<File | null>(null), lost = $state(false), count = 0, turn = 0;
  let of = "", awake = new Float32Array(neurons.length);
  /** How far each neuron fired for what is on it. */
  async function woke() {
    const now = turns.flatMap(({ its }) => its.map(({ id }) => id)).join();
    if (now === of) return;
    const each = new Float32Array(neurons.length);
    for (const { its } of turns) for (const knot of its) for (const { act } of (await daughter.traced(talk.way(knot.up), knot.ids, ribbons(knot.tied))).strokes ?? []) act.forEach((much, n) => { each[n] = Math.max(each[n], much / neurons[n].max); });
    [of, awake] = [now, each];
  }
  $effect(() => {
    const wanted = { parts, night: theme.mode === "dark", english, address };
    // (Not before it has been seen being written.)
    if (director.playing || !parts.length) return;
    const own = ++turn;
    untrack(async () => {
      try {
        await woke();
        if (own !== turn) return;
        const canvas = await picture({ ...wanted, awake }), blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
        if (own !== turn || !blob) return;
        const url = await new Promise<string>((done) => { const reads = new FileReader(); reads.onload = () => done(reads.result as string); reads.readAsDataURL(blob); });
        if (own !== turn) return;
        file = new File([blob], "daughter.png", { type: "image/png" });
        shown = [...shown.slice(-1), { url, n: ++count }];
        lost = false;
      } catch { if (own === turn) lost = true; }
    });
  });

  const text = $derived(written(parts, english)), copies = typeof ClipboardItem !== "undefined" && !!navigator.clipboard?.write;
  /** A phone sends a picture on, or puts it with its others, from a sheet of its own; elsewhere it is saved. */
  const sends = $derived(!!file && matchMedia("(pointer: coarse)").matches && !!navigator.canShare?.({ files: [file] }));
  let did = $state<"picture" | "text" | null>(null), failed = $state(false), since = 0;
  async function doing(what: "picture" | "text", act: () => Promise<void>) {
    failed = false;
    try { await act(); did = what; clearTimeout(since); since = window.setTimeout(() => { did = null; }, 1900); } catch { failed = true; }
  }
  const copy = () => doing("picture", () => navigator.clipboard.write([new ClipboardItem({ "image/png": file! })]));
  function save() {
    const url = URL.createObjectURL(file!), link = Object.assign(document.createElement("a"), { href: url, download: file!.name });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 20_000);
  }
  /** (Closing that sheet without sending is no failure.) */
  function send() { navigator.share({ files: [file!] }).catch((error: Error) => { if (error.name !== "AbortError") save(); }); }
</script>

<aside class="share" aria-label="Share this verse" out:fade={yields()}>
  <header>
    <h2>Share this verse</h2>
    <button type="button" class="close" aria-label="Close" onclick={() => { view.more = null; }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.500 6.200C10 10 13.500 13.700 17.600 17.700M17.700 6.300C14 9.800 10 13.900 6.300 17.800" /></svg></button>
  </header>
  <div class="frame">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="paper" tabindex="0" role="group" aria-label="The picture">
      {#each shown as { url, n }, i (n)}<img src={url} alt={i === shown.length - 1 ? text : ""} class:under={i < shown.length - 1} />{/each}
      {#if lost && !shown.length}<p role="status">This browser couldn’t make the picture. You can still copy the text.</p>{/if}
    </div>
  </div>
  <div class="on" role="group" aria-label="On the picture">
    <button type="button" class="tool" aria-pressed={english} onclick={() => album.set({ english: !english })}><span class="chop" lang="zh-Hant" aria-hidden="true">譯</span>English</button>
    <button type="button" class="tool" aria-pressed={address} onclick={() => album.set({ address: !address })}><span class="chop" lang="zh-Hant" aria-hidden="true">址</span>Address</button>
    {#if whole.length > 1}<button type="button" class="tool" aria-pressed={all} onclick={() => { all = !all; }}><span class="chop" lang="zh-Hant" aria-hidden="true">全</span>Whole verse</button>{/if}
  </div>
  <div class="acts">
    {#if copies}<button type="button" class="main" class:did={did === "picture"} disabled={!file} onclick={copy}><span>Copy picture</span><span aria-hidden={did !== "picture"}>Copied</span></button>{/if}
    <button type="button" class:did={did === "text"} onclick={() => doing("text", () => clip(text))}><span>Copy text</span><span aria-hidden={did !== "text"}>Copied</span></button>
    <button type="button" disabled={!file} onclick={sends ? send : save}>{sends ? "Send" : "Save"}</button>
    {#if failed}<p role="status">This browser couldn’t copy it. You can save the picture instead.</p>{/if}
  </div>
  <p class="unseen" role="status">{did ? "Copied" : ""}</p>
</aside>

<style>
  .share { display: grid; grid-template-rows: auto minmax(0, 1fr) auto auto; height: 100%; min-height: 0; }
  header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; }
  h2 { margin: 0; font: var(--type-title); letter-spacing: -.01em; }
  .close { display: grid; place-items: center; width: 40px; height: 44px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink3); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  /* The sheet is as large as there is room for in its own shape, whichever way that is short. */
  .frame { container: frame / size; display: grid; place-items: center; min-height: 0; margin: 6px 0 10px; }
  .paper { display: grid; align-content: start; width: min(100cqw - 4px, (100cqh - 12px) * .75); aspect-ratio: 3 / 4; border-radius: 3px 4px 3px 5px; background: var(--paper); box-shadow: 0 0 0 1px var(--line), 0 14px 34px -18px #25211966; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; outline: none; }
  .paper::-webkit-scrollbar { display: none; }
  .paper:focus-visible { outline: 2px solid var(--red); outline-offset: 3px; }
  img { grid-area: 1 / 1; display: block; width: 100%; height: auto; animation: wet .5s var(--soak) backwards; -webkit-touch-callout: default; }
  img.under { animation: none; }
  @keyframes wet { from { opacity: 0; } }
  .paper p { grid-area: 1 / 1; margin: 40% 28px 0; color: var(--ink2); font: italic 400 18px/26px var(--serif); text-align: center; text-wrap: balance; }
  .on { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 6px; }
  .share .on .tool { gap: 8px; padding: 0 12px 0 9px; font: var(--type-control); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 6px; padding: 8px 0 4px; }
  .acts button { display: grid; place-items: center; min-height: 44px; padding: 0 16px; border: 0; border-radius: var(--brushed); background: none; color: var(--red); font: 400 17px/24px var(--serif); white-space: nowrap; cursor: pointer; transition: background-color .25s, opacity .3s, scale .3s var(--soak); }
  .acts button:disabled { opacity: .45; cursor: inherit; }
  .acts .main { padding: 0 22px; background: var(--stamp); color: #fff9f0; }
  .acts .main:active { scale: .97; }
  .acts span { grid-area: 1 / 1; transition: opacity .25s, filter .25s; }
  .acts span + span, .did span:first-child { opacity: 0; filter: blur(3px); }
  .did span + span { opacity: 1; filter: none; }
  .acts p { flex-basis: 100%; margin: 0; color: var(--ink2); font: 400 16px/23px var(--serif); text-align: center; }
  @container look (max-width: 345px) {
    .on { gap: 0; }
    .share .on .tool { gap: 6px; padding: 0 7px 0 6px; }
    .acts { gap: 0; }
    .acts button { padding: 0 12px; }
    .acts .main { margin-right: 4px; padding: 0 17px; }
  }
  @container look (max-width: 300px) { .share .on .tool { gap: 5px; padding: 0 5px; } .acts button { padding: 0 9px; font-size: 16px; } .acts .main { padding: 0 14px; } }
  /* In a window that is low for its width, what it is to be is chosen beside it: the sheet is larger so. */
  @media (max-height: 800px) {
    @container look (min-width: 470px) {
      .share { grid-template: "head head" auto "frame on" minmax(0, 1fr) "frame acts" auto / minmax(0, 1fr) auto; column-gap: 26px; }
      header { grid-area: head; }
      .frame { grid-area: frame; }
      .paper { justify-self: start; }
      .on { grid-area: on; flex-direction: column; justify-content: start; align-items: start; padding-top: 8px; margin-left: -9px; }
      .acts { grid-area: acts; flex-direction: column; align-items: stretch; width: 150px; padding-bottom: 14px; }
      .acts p { flex-basis: auto; }
    }
  }
  @media (min-width: 600px) and (max-height: 520px), (min-width: 540px) and (max-height: 420px) { .share { grid-template-columns: calc((100 * var(--svh) - 126px) * .75) auto; column-gap: 44px; justify-content: center; } }
  @media (max-width: 599px), (max-width: 859px) and (min-height: 521px), (max-height: 520px) { h2 { font: 400 25px/32px var(--serif); } header { min-height: 44px; } }
  @media (hover: hover) { .close:hover { background: var(--wash); color: var(--ink); } .acts button:not(.main, :disabled):hover { background: var(--wash); } .acts .main:not(:disabled):hover { background: color-mix(in srgb, var(--stamp) 88%, #000); } }
</style>
