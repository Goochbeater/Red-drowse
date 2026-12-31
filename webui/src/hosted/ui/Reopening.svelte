<script lang="ts">
  // The page was loaded again with a model open. Until that is back its own first screen stands here, and its river is lit
  // layer by layer, as far as it is loaded.
  import { onMount } from "svelte";
  import type { HostedShellController } from "../../lib/shell";
  import Arrival from "./Arrival.svelte";
  import DoorHeader from "./DoorHeader.svelte";
  import { Door } from "./door.svelte";
  import type { OpenBefore } from "./entryMemory";

  let { controller, before, last }: { controller: HostedShellController; /** What was open, where that is known. */ before: OpenBefore | null; /** The model that was opened last. */ last: string | null } = $props();
  // svelte-ignore state_referenced_locally (a page is one visit's, and has one shell)
  const door = new Door(controller, { first: false, wanted: before?.id ?? last, reopen: false, onopen: () => {} });
  onMount(() => door.start());
  $effect(() => { const { modelVariantId: opens } = door.snapshot.runtime; if (opens) door.chosen = opens; });
</script>

<div class="reopening">
  <DoorHeader {controller} places={false} />
  <main aria-busy="true">
    <div class="sr-only" role="status" aria-live="polite">{door.model ? `Opening ${door.model.name}.` : ""}</div>
    <Arrival {door} again={before} live />
  </main>
</div>

<style>
  .reopening { min-height: 100dvh; }
  main { display: grid; grid-template-columns: minmax(0, 1fr); }
</style>
