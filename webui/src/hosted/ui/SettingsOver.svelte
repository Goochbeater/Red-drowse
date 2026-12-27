<script lang="ts">
  // Settings outside of the app: over the public pages how things look, and at the door also what is kept on this device.
  import type { HostedShellController } from "@stdlogits/drowse/webui/lib/shell";
  import Settings from "@stdlogits/drowse/webui/lib/ui/Settings.svelte";
  import Over from "./Over.svelte";

  let { controller = null, onclose }: { controller?: HostedShellController | null; onclose: () => void } = $props();
</script>

<Over title="Settings" narrow {onclose}>
  <Settings>
    {#if controller}{#await import("./DeviceSettings.svelte") then { default: DeviceSettings }}<DeviceSettings controller={controller.hostedController()} onwanted={(id, wanted) => controller.setReadingWanted(id, wanted)} />{/await}{/if}
  </Settings>
</Over>
