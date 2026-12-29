<script lang="ts">
  // The ways a text could go on from its end, one under the other, to choose from. The one that is chosen joins the text.
  import { expand } from "@stdlogits/logprob";
  import { writing } from "../../lib/loom/ways.svelte";
  import { split } from "../../lib/simple/typeset";
  import { sheet } from "../../lib/ink/change";
  import { page } from "../../lib/writing/page.svelte";
  import type { LoomNodeJSON } from "../../lib/types";

  let { list, onpick, onleave }: { list: readonly LoomNodeJSON[]; onpick: (way: string, event: MouseEvent) => void; onleave: (event: MouseEvent) => void } = $props();
  const now = $derived(writing());
  /** (What stands before its first word is seen once it is in the text.) */
  function words(node: LoomNodeJSON): string[] {
    const all = now?.id === node.id ? now.tokens.map(({ text }) => text) : node.tokens?.length ? node.tokens.map(({ text }) => text) : [node.text], first = all.findIndex((text) => text.trim());
    return first < 0 ? [] : [all[first].trimStart(), ...all.slice(first + 1)];
  }
  function arrive(el: HTMLElement, id: string): void { if (now?.id === id) sheet.set(el, { host: el.closest<HTMLElement>("button")! }); }
</script>

<div class="others" role="group" aria-label="Ways on">
  {#each list as node (node.id)}
    {@const own = words(node)}
    <button type="button" class="way" data-catch aria-label={own.join("").trim() || "This one is being written"} aria-busy={now?.id === node.id} in:expand={{ duration: 220 }} onclick={(event) => onpick(node.id, event)}>{#each own as word, i (i)}{@const [lead, rest] = split(word)}{lead}{#if rest.trim()}<span data-t use:arrive={node.id}>{rest}</span>{:else}{rest}{/if}{/each}{"\u200b"}</button>
  {/each}
  {#if !page.busy}<div class="none" in:expand={{ duration: 220 }}><button type="button" onclick={onleave}>None of these</button></div>{/if}
</div>

<style>
  /* (They end where the bar under them does, which stands `--out` px out of the text on either side.) */
  .others { display: grid; gap: 8px; }
  .way { display: block; width: calc(100% + 2 * var(--out)); min-height: 54px; margin: 0 calc(-1 * var(--out)); padding: 12px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--tint) 9%, transparent); color: color-mix(in oklab, var(--tint) 52%, var(--ink)); font: 400 17px/27px var(--text); text-align: start; white-space: pre-wrap; overflow-wrap: anywhere; cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .way:active { scale: 0.99; }
  @media (hover: hover) { .way:hover { background: color-mix(in oklab, var(--tint) 17%, transparent); } }
  .none button { height: 32px; margin-left: -10px; padding: 0 10px; border: 0; border-radius: var(--r-pill); background: none; color: var(--ink3); font: var(--type-small); font-weight: 500; cursor: pointer; }
  @media (hover: hover) { .none button:hover { background: color-mix(in oklab, var(--tint) 10%, transparent); color: var(--ink); } }
  @media (hover: none) { .none button { height: 44px; } }
  @media (max-width: 859px) { .way { padding: 10px 16px; } }
</style>
