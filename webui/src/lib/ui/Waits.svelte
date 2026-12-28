<script lang="ts">
  // Something is being worked out, and nobody knows for how long: what it is, over the same thread of light as every
  // other wait. It only shows once it has taken a moment.
  import { fadeIn } from "@stdlogits/logprob";
  import Loading from "./Loading.svelte";

  let { what, delay = 600 }: { what: string; delay?: number } = $props();
</script>

<div class="waits" role="status" in:fadeIn={{ delay }}><Loading small {what} share={null} /></div>

<style>
  .waits { box-sizing: border-box; width: min(100%, 268px); }
  .waits :global(.what) { color: var(--ink2); }
</style>
