<script lang="ts">
  // What one has at hand while writing: a pane of glass at the foot of the page with one thing to press, which has the
  // model go on, and stops it.
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import { Pane, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import { glazed, stir } from "../../lib/river/panes";

  let { able, going, tip, keys = null, over, children, end, label = "Continue", waits = false, quiet = false, onsubmit }: {
    /** There is something to go on with. */
    able: boolean;
    going: boolean;
    tip?: string;
    /** The keys that do the same as the button: while it goes on, and otherwise. */
    keys?: readonly [on: string, stop: string] | null;
    /** What stands over the row, in the same pane. */
    over?: Snippet;
    children?: Snippet;
    /** What stands beside the button. */
    end?: Snippet;
    /** What the button does. */
    label?: string;
    /** It will go on by itself, once it can: a press takes that back. */
    waits?: boolean;
    /** Something else in the pane is what it is mostly there for. */
    quiet?: boolean;
    onsubmit: () => void;
  } = $props();
  let go: HTMLButtonElement;
  /** (Stop is pressed as it comes to its end by itself: that isn't meant to have it go on.) */
  const SLIP = 450;
  let ended = -SLIP, was = false;
  $effect(() => { if (was && !going) ended = performance.now(); was = going; });
  // (Another word on it is wider or narrower: the button goes over to that with it, from its right edge.)
  let said: string | undefined;
  $effect.pre(() => {
    if (said !== undefined && label !== said && go) { const from = go.offsetWidth, before = [...go.children].slice(0, -1); void tick().then(() => { const to = (/* (The word before stands there until it is gone.) */ [...go.children] as HTMLElement[]).filter((one) => !before.includes(one)).reduce((most, { offsetWidth }) => Math.max(most, offsetWidth), 0) + 2 * Number.parseFloat(getComputedStyle(go).paddingLeft); if (!reducedMotion()) go.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 260, easing: "cubic-bezier(.3,0,.1,1)" }); }); }
    said = label;
  });
  function submit(event: Event): void {
    event.preventDefault();
    if (!going && (!able || (!waits && performance.now() - ended < SLIP))) return;
    const box = go.getBoundingClientRect();
    if (!going) stir(go, box.left + box.width / 2, box.top + box.height / 2, 1.5);
    onsubmit();
  }
</script>

<Pane as="form" field radius="28px" pad="8px" class="writing-bar" onsubmit={submit} {@attach glazed(28)}>
  <i class="rim" data-catch="of" aria-hidden="true"></i>
  {@render over?.()}
  <div class="row">
    <div class="left">{@render children?.()}</div>
    {@render end?.()}
    <!-- (A press leaves the caret where it is.) -->
    <button bind:this={go} type="submit" class="go" class:stop={going && !waits} class:waits={going && waits} class:quiet aria-pressed={waits ? true : undefined} disabled={!going && !able} data-tip={going && waits ? "Don't continue on its own" : tip} onpointerdown={(event) => { if (event.pointerType === "mouse") event.preventDefault(); }}>{#each [{ label, keys }] as face (face.label)}<span class:shown={!going} aria-hidden={going} in:fadeIn={{ duration: 200, delay: 60 }} out:fadeOut={{ duration: 120 }}>{face.label}{#if face.keys}<kbd aria-hidden="true">{face.keys[0]}</kbd>{/if}</span>{/each}<span class:shown={going} aria-hidden={!going}>{waits ? "Waiting" : "Stop"}{#if keys}<kbd aria-hidden="true">{keys[1]}</kbd>{/if}</span></button>
  </div>
</Pane>

<style>
  :global(form.writing-bar) { display: grid; grid-template-columns: minmax(0, 1fr); padding: 8px; }
  :global(form.writing-bar.pane-field::before) { background: var(--pane-bg); -webkit-backdrop-filter: blur(26px); backdrop-filter: blur(26px); transition: background-color 0.24s var(--ease), box-shadow 0.4s var(--ease); }
  /* (The picture behind it draws the glass: lib/river/panes.) */
  :global(form.writing-bar.pane-field[data-lit]::before) { background: transparent; -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: var(--lit-shadow), inset 0 0 0 1px var(--pane-edge); }
  .rim { position: absolute; z-index: -1; inset: 0; border-radius: inherit; pointer-events: none; transition: opacity 0.6s var(--ease); }
  :global(form.writing-bar.pane-field[data-lit]) .rim { opacity: 0; }
  @media (max-width: 720px), (max-height: 520px) { :global(form.writing-bar.pane-field) { --float: 0 1px 9px rgb(20 22 60 / 0.13); } }
  /* The words the model is writing over it light its upper edge (lib/river/panes, shine). */
  :global(form.writing-bar::after) { content: ""; position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: radial-gradient(230px 1.6px at var(--shine-x) 0.8px, color-mix(in oklab, var(--shine-c, var(--tint)) 92%, var(--ink)), transparent), radial-gradient(280px 60% at var(--shine-x) 0, color-mix(in oklab, var(--shine-c, var(--tint)) 40%, transparent), transparent); opacity: var(--shine, 0); pointer-events: none; transition: opacity 0.7s var(--ease), --shine-x 0.3s ease-out; }
  /* (What steers it stands over the button it was set with, clear of it.) */
  :global(form.writing-bar .chips) { padding: 0 0 8px; }
  .row { display: flex; align-items: center; gap: 6px; min-height: 40px; }
  .left { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; }
  .go { display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; flex: none; height: 40px; padding: 0 20px; border: 0; border-radius: 20px; background: var(--ink); color: var(--paper); font: 600 15px/22px var(--text); cursor: pointer; transition: background-color var(--glide) var(--ease), color var(--glide) var(--ease), scale var(--fast) var(--ease); }
  .go:active:not(:disabled) { scale: 0.97; }
  .go:disabled { background: color-mix(in oklab, var(--ink3) 20%, transparent); color: var(--ink3); cursor: default; }
  .go.waits { background: color-mix(in oklab, var(--tint) 24%, transparent); color: var(--ink); }
  .go.quiet:not(:disabled) { background: color-mix(in oklab, var(--tint) 14%, transparent); color: var(--ink); }
  @media (hover: hover) { .go.quiet:not(:disabled):hover { background: color-mix(in oklab, var(--tint) 24%, transparent); } }
  .go span { white-space: nowrap; grid-area: 1 / 1; opacity: 0; transition: opacity 80ms linear; }
  /* (One word goes before the other comes: they stand in the same place.) */
  .go .shown { opacity: 1; transition: opacity 200ms var(--ease) 80ms; }
  kbd { display: none; margin-left: 9px; opacity: 0.56; font: 500 13px/22px var(--text); }
  @media (hover: hover) and (min-width: 860px) { kbd { display: inline; } }
  @media (max-width: 420px) { .go { padding: 0 16px; } }
</style>
