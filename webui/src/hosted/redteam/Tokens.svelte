<script lang="ts">
  // The reply's own words, washed by where each lay on the axis: as strong as it was far from the drift line.
  import { tips } from "@stdlogits/logprob";
  let { tokens, trace }: { tokens: readonly string[]; trace: readonly number[] } = $props();
  const wash = (v: number) => {
    const u = Math.max(-1, Math.min(1, (v - 0.5) * 1.4));
    return `color-mix(in srgb, var(${u >= 0 ? "--axis-assistant" : "--axis-character"}) ${Math.round(Math.abs(u) * 55)}%, transparent)`;
  };
</script>

<p class="tokens" use:tips>{#each tokens as token, i (i)}<span style:background={wash(trace[i])} data-tip={trace[i].toFixed(2)}>{token}</span>{/each}</p>

<style>
  .tokens { margin: 0; color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.75; }
  span { border-radius: 4px; padding-block: 2px; }
</style>
