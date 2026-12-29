<script lang="ts">
  // The bar under a text: what steers it, how much is written at a time, several ways on to choose from, and going on.
  import type { Snippet } from "svelte";
  import { Icon, Segmented, expand, fadeIn, fadeOut } from "@stdlogits/logprob";
  import type { Long } from "../../lib/loom/ways.svelte";
  import { ready } from "../../lib/writing/spans";
  import { page } from "../../lib/writing/page.svelte";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { loomNavigate, loomTree } from "../../lib/stores/loom.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { steerRack } from "../../lib/stores/steering.svelte";
  import { simpleUi } from "../../lib/stores/mode.svelte";
  import { heldAgainst } from "../../lib/simple/versus";
  import Chips from "../simple/Chips.svelte";
  import Bar from "./Bar.svelte";

  let { narrow, tight = false, over: loom, ongo, onways, onstop, onwrite, onchat }: {
    /** A phone has no room for all of it. */
    narrow: boolean;
    tight?: boolean;
    /** In the loom: what ways are written with there. From there one goes to the page (`onwrite`). */
    over?: Snippet;
    ongo: (at?: number) => void;
    onways: (event: MouseEvent) => void;
    onstop: () => void;
    onwrite?: () => void;
    onchat: () => void;
  } = $props();
  const HOW: { value: Long; label: string }[] = [{ value: "short", label: "Short" }, { value: "long", label: "Long" }, { value: "whole", label: "Full" }];
  const steering = $derived(steerRack.entries.size + (steerRack.readOnlyRecipe ? 1 : 0)), some = $derived(ready(page.text).trim().length > 0);
  /** A model that answers questions, told in Technical to go on with a text. That is kept, and this is the way back from here. */
  const raw = $derived(sessionState.info?.is_base_model !== true);
  const here = $derived(page.busy ? null : page.here), pair = $derived(page.busy ? null : heldAgainst(page.end, simpleUi.versus, loomTree.nodes));
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  function steer(): void { simpleUi.steerOpen = !simpleUi.steerOpen; if (simpleUi.steerOpen) simpleUi.chatsOpen = false; }
  /** (A tip over a finger would stay where the finger was, over what has come up there.) */
  const told = (text: string) => (typeof matchMedia === "function" && matchMedia("(hover: hover)").matches ? text : undefined);
  /** The caret stays where it is, by a finger too: what is pressed here goes on from it. */
  const keep = (event: MouseEvent) => event.preventDefault();
  // (What the page has in this row and the loom hasn't goes before the loom's own rows come, and comes once they are gone.)
  const COMES = { delay: 150, duration: 160 }, GOES = { duration: 100 };
</script>

{#snippet back()}<button type="button" class="tool on" aria-pressed="true" disabled={genStatus.active} data-tip="The model continues your text without the chat format. Press to chat again" onclick={onchat}><span>Raw text</span></button>{/snippet}
{#snippet from()}<button type="button" class="tool" data-tip={told("Go on from the cursor. What comes after it stays in the Loom")} onmousedown={keep} onclick={() => { if (here !== null) ongo(here); }}>From here</button>{/snippet}
{#snippet ways()}<button type="button" class="tool" disabled={!some || page.busy} data-tip={page.busy || page.fan ? undefined : told("Write three short continuations to choose from")} onmousedown={keep} onclick={onways}>{#if tight}<Icon name="branch" size={16} /><span class="sr">3 ways</span>{:else}{page.fan ? "3 more" : "3 ways"}{/if}</button>{/snippet}

<Bar able={onwrite ? !genStatus.active : some} going={!onwrite && page.busy} label={onwrite ? "Write here" : undefined} quiet={onwrite !== undefined} tip={onwrite ? "Go on with this passage on its page" : undefined} keys={onwrite ? null : [mac ? "⌘↵" : "Ctrl ↵", "Esc"]} onsubmit={() => (onwrite ? onwrite() : page.busy ? onstop() : ongo())}>
  {#snippet over()}
    {@render loom?.()}
    {#if raw && narrow}<div class="line">{@render back()}</div>{/if}
    {#if pair}
      <div class="versus" transition:expand={{ duration: 200 }}><Segmented label="Which text" options={pair.options} value={page.end?.nodeId ?? ""} onchange={(id) => { page.last = "model"; void loomNavigate(id); }} /><span>{pair.said}</span><button type="button" aria-label="Stop comparing" onclick={() => { simpleUi.versus = null; }}><Icon name="close" size={14} /></button></div>
    {/if}
    <Chips onsteer={steer} />
  {/snippet}
  <button type="button" class="tool" class:on={steering > 0} aria-expanded={simpleUi.steerOpen} aria-label={narrow ? "Steer" : undefined} onclick={steer}><Icon name="sliders" size={16} />{#if !narrow}<span>Steer</span>{/if}{#if steering}<b>{steering}</b>{/if}</button>
  {#if onwrite}{#if raw && !narrow}{@render back()}{/if}
  {:else if narrow}
    <span class="some" in:fadeIn={COMES} out:fadeOut={GOES}><label class="tool much"><select aria-label="How much it writes at a time" bind:value={page.much}>{#each HOW as { value, label } (value)}<option {value}>{label}</option>{/each}</select><Icon name="down" size={14} /></label></span>
  {:else}
    <span class="some" in:fadeIn={COMES} out:fadeOut={GOES}><Segmented label="How much it writes at a time" options={HOW} value={page.much} onchange={(much: Long) => { page.much = much; }} />
    {#if raw}{@render back()}{/if}</span>
  {/if}
  {#snippet end()}
    {#if onwrite}<!-- (The ways are written with what stands over it.) -->
    {:else if narrow}
      <span class="one" in:fadeIn={COMES} out:fadeOut={GOES}>{#key here !== null}<span in:fadeIn out:fadeOut>{#if here !== null}{@render from()}{:else}{@render ways()}{/if}</span>{/key}</span>
    {:else}
      {#if here !== null}<span in:fadeIn out:fadeOut>{@render from()}</span>{/if}
      <span class="some" in:fadeIn={COMES} out:fadeOut={GOES}>{@render ways()}</span>
    {/if}
  {/snippet}
</Bar>

<style>
  .tool { position: relative; display: inline-flex; align-items: center; gap: 7px; flex: none; height: 40px; padding: 0 14px 0 12px; border: 0; border-radius: var(--r-in); background: none; color: var(--ink2); font: var(--type-control); white-space: nowrap; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .tool:active:not(:disabled) { scale: 0.97; }
  .tool:disabled { color: var(--ink-off); cursor: default; }
  .tool[aria-expanded="true"] { background: color-mix(in oklab, var(--tint) 13%, transparent); color: var(--ink); }
  .tool.on { background: color-mix(in oklab, var(--tint) 18%, transparent); color: var(--ink); }
  .tool b { display: grid; place-items: center; min-width: 20px; height: 20px; margin-right: -4px; padding: 0 5px; border-radius: 10px; background: var(--tint); color: var(--paper); font: 600 12px/20px var(--text); }
  @media (hover: hover) { .tool:hover:not(.on, :disabled) { background: color-mix(in oklab, var(--tint) 10%, transparent); color: var(--ink); } }
  .much { gap: 2px; padding: 0 8px 0 0; }
  select { appearance: none; -webkit-appearance: none; height: 40px; margin: 0; padding: 0 0 0 12px; border: 0; outline: 0; background: none; color: inherit; font: inherit; font-size: 16px; cursor: pointer; }
  .much:has(:focus-visible) { outline: 2px solid var(--tint); }
  option { background: var(--menu); color: var(--ink); }
  .some { display: flex; align-items: center; gap: 6px; }
  .one { display: grid; justify-items: end; }
  .one > span { grid-area: 1 / 1; }
  .line { display: flex; padding-bottom: 6px; }
  .versus { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; padding: 0 0 6px; color: var(--ink2); font: var(--type-small); }
  .versus > span { text-wrap: pretty; }
  .versus > button { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink2); cursor: pointer; }
  @media (max-width: 480px) { .versus > span { grid-area: 2 / 1 / 3 / 4; padding: 0 12px 4px; } .versus > button { grid-area: 1 / 3; } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
