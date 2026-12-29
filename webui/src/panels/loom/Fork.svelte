<script lang="ts">
  // A word of the loom, pressed: what else the model might have written there, each as likely as it was, to go that way
  // instead; or so many ways on from the word as it stands. One that has been gone already is gone to, not written again.
  import { Icon, fadeOut, rise } from "@stdlogits/logprob";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { percent } from "../../lib/simple/word";
  import type { Passage, Word } from "../../lib/loom/delta";
  import { ways } from "../../lib/loom/ways.svelte";

  let { word, taken, exact, x, y, side, most, busy, onswap, ongo, onwrite, onlook, onclose }: {
    word: Word;
    /** The ways that part here, by the word each begins with. */
    taken: ReadonlyMap<number, Passage>;
    /** Every token by itself, and not once for all that look alike. */
    exact: boolean;
    /** Where it stands: under the word or over it (its middle, and the edge that faces the word), or beside it (its corner). */
    x: number; y: number; side: "under" | "over" | "beside";
    /** How high it can be. */
    most: number;
    busy: boolean;
    onswap: (id: number) => void;
    ongo: (one: Passage) => void;
    onwrite: () => void;
    onlook: () => void;
    onclose: () => void;
  } = $props();
  const shown = (text: string) => formatTokenDisplay(text).trim() || formatTokenDisplay(text);
  interface Row { ids: number[]; text: string; p: number; own: boolean }
  const rows = $derived.by(() => {
    const all: Row[] = [];
    for (const { id, text, p, own } of [{ id: word.id ?? -1, text: word.text, p: word.p ?? 0, own: true }, ...(word.others ?? []).map((other) => ({ ...other, own: false }))]) {
      const look = shown(text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"'), same = exact ? undefined : all.find((row) => shown(row.text).replace(/[‘’]/g, "'").replace(/[“”]/g, '"') === look);
      if (same) { same.ids.push(id); same.p += p; } else all.push({ ids: [id], text, p, own });
    }
    // (What it would as good as never have written says nothing, unless there is little else.)
    return all.sort((a, b) => b.p - a.p).filter((row, i) => row.own || i < 3 || row.p >= 0.002).slice(0, 6);
  });
  const wayOf = (row: Row): Passage | null => { for (const id of row.own ? [] : row.ids) { const own = taken.get(id); if (own) return own; } return null; };
</script>

<svelte:window onpointerdowncapture={(event) => { if (!(event.target as Element).closest(".fork, .ways, .writing-bar .go, [role=application]")) onclose(); }} onkeydowncapture={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onclose(); } }} />

<div data-catch class="fork keep {side}" style:left="{x}px" style:top="{y}px" style:max-height="{most}px" in:rise={{ y: side === "over" ? 6 : -6 }} out:fadeOut role="dialog" aria-label="What else could follow here">
  {#if rows.length > 1}
    <ul>
      {#each rows as row (row.ids[0])}
        {@const way = wayOf(row)}
        <li><button type="button" class:own={row.own} disabled={row.own || (busy && !way)} onclick={() => (way ? ongo(way) : onswap(row.ids[0]))} aria-label="{shown(row.text)}, {percent(row.p)}{row.own ? ', as it stands' : way ? ', written already' : ''}">
          <i style:width="{(row.p * 100).toFixed(2)}%"></i><span>{shown(row.text)}</span>{#if way}<Icon name="branch" size={14} />{/if}<em>{percent(row.p)}</em>
        </button></li>
      {/each}
    </ul>
  {/if}
  <div class="acts"><button type="button" class="go" disabled={busy} onclick={onwrite}>{ways.count === 1 ? "Go on from here" : `${ways.count} ways from here`}</button><button type="button" onclick={onlook}>Look inside</button></div>
</div>

<style>
  .fork { position: absolute; z-index: 23; box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; width: 268px; padding: 6px; translate: -50% 0; border-radius: 26px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(22px); backdrop-filter: blur(22px); cursor: default; }
  .over { translate: -50% -100%; }
  .beside { translate: none; }
  ul { display: grid; flex: 0 1 auto; gap: 2px; min-height: 0; margin: 0; padding: 0; overflow-y: auto; overscroll-behavior: contain; border-radius: 20px; list-style: none; scrollbar-width: none; }
  li button { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; min-height: 36px; padding: 8px 12px; overflow: hidden; border: 0; border-radius: 20px; background: none; color: var(--ink); font: 500 15px/20px var(--text); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  li i { position: absolute; inset: 0 auto 0 0; min-width: 5px; border-radius: 0 3px 3px 0; background: color-mix(in oklab, var(--tint) 15%, transparent); }
  li span { position: relative; flex: 1; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  li em { position: relative; color: var(--ink2); font: 500 13px/18px var(--text); font-style: normal; font-variant-numeric: tabular-nums; }
  li button :global(svg) { position: relative; color: var(--tint); }
  li button:disabled { cursor: default; }
  li button:disabled:not(.own) { opacity: var(--off); }
  .own { font-weight: 650; }
  .own i { background: color-mix(in oklab, var(--tint) 30%, transparent); }
  @media (hover: hover) { li button:not(:disabled):hover { background: color-mix(in oklab, var(--tint) 10%, transparent); } }
  .acts { display: flex; flex: none; gap: 6px; }
  .acts button { flex: 1; height: 40px; padding: 0 12px; border: 0; border-radius: 20px; background: var(--wash2); color: var(--ink); font: var(--type-control); white-space: nowrap; cursor: pointer; transition: scale var(--fast) var(--ease), background-color var(--glide) var(--ease), color var(--glide) var(--ease); }
  .acts button:active:not(:disabled) { scale: 0.97; }
  .acts button:disabled { background: var(--wash2); color: var(--ink-off); cursor: default; }
  .acts .go { background: var(--ink); color: var(--paper); }
  @media (pointer: coarse) { li button { min-height: 44px; } .acts button { height: 44px; } }
</style>
