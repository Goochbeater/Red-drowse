<script lang="ts">
  // Beside the visitor's own line: to say it another way.
  import { view } from "./view.svelte";

  let { onclick, at }: { onclick: () => void; /** Where the middle of it stands on its sheet, px, if that isn't always the same. */ at?: readonly [x: number, y: number] } = $props();
</script>

<button type="button" class="redo" data-key="redo" style:left={at && `${at[0]}px`} style:top={at && `${at[1]}px`} aria-label="Change your line" data-tip={view.redo === null ? "Change your line" : undefined} {onclick}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.900 19.200C5.300 17.300 5.700 16.100 6.600 14.900L15.900 5.300C17 4.300 19.800 6.900 18.700 8.100L9.200 17.500C8 18.300 6.800 18.800 4.900 19.200ZM14.200 7.200C15.300 7.700 16.300 8.700 16.900 9.800" /></svg></button>
