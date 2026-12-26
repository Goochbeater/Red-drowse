<script lang="ts">
  // The conversation's own text, each token shaded by how strongly a unit fires on it, or by how much one position looks at
  // it. Pressing a token takes the reader there.
  let { tokens, values, at = -1, named = null, onpick, label }: {
    tokens: readonly string[]; values: readonly (number | null)[];
    /** The token the cursor is on. */
    at?: number;
    /** What a token's number means, for its tip. */
    named?: ((value: number) => string) | null;
    onpick?: (index: number) => void; label: string;
  } = $props();
  const top = $derived(values.reduce<number>((most, v) => Math.max(most, v ?? 0), 1e-9));
  const share = (v: number | null) => Math.max(0, (v ?? 0) / top);
  // A long text opens where it is strongest, or on the cursor's token: that is the part to read.
  let box: HTMLElement | null = $state(null);
  const strongest = $derived(values.reduce<number>((best, v, i) => ((v ?? 0) > (values[best] ?? 0) ? i : best), 0));
  $effect(() => {
    const own = box?.children[at >= 0 ? at : strongest] as HTMLElement | undefined;
    if (box && own) box.scrollTop = own.offsetTop - box.offsetTop < box.clientHeight - 28 ? 0 : own.offsetTop - box.offsetTop - 84;
  });
  function press(event: MouseEvent): void { const own = (event.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (own) onpick?.(Number(own.dataset.i)); }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<p class="shaded" bind:this={box} class:press={onpick !== undefined} onclick={press} aria-label={label}>{#each tokens as token, i (i)}{@const s = share(values[i])}{#if token === ""}<span data-i={i} class="gap">∅</span>{:else}<span data-i={i} class:on={i === at} style:--a={s > 0.04 ? `${Math.round(8 + 52 * s ** 0.8)}%` : undefined} class:lit={s > 0.04} data-tip={s > 0.04 && named ? named(values[i] ?? 0) : undefined}>{token}</span>{/if}{/each}</p>

<style>
  .shaded { max-height: 252px; margin: 0; overflow: auto; color: var(--ink2); font: 400 15px/28px var(--text); white-space: pre-wrap; overflow-wrap: anywhere; scrollbar-width: thin; }
  span { border-radius: 4px; padding: 3px 0; transition: background-color var(--fast) var(--ease); }
  .press span { cursor: pointer; }
  .press span:hover { background: var(--wash2); }
  .lit { background: color-mix(in oklab, var(--tint) var(--a), transparent); color: var(--ink); }
  .press .lit:hover { background: color-mix(in oklab, var(--tint) var(--a), var(--wash2)); }
  .on { box-shadow: 0 2px 0 var(--ink); color: var(--ink); }
  .gap { color: var(--ink3); }
</style>
