<script lang="ts" generics="Props extends Record<string, unknown>">
  // A part of the page that is fetched when it is about to be seen. Its place is kept for it, as tall as it is going to be,
  // so nothing under it moves when it comes.
  import { onMount, type Component } from "svelte";
  import { fadeIn } from "@stdlogits/logprob";
  import { comes } from "./comes";

  let { load, props, high = "0px", near = "700px", early = 0, waits = false }: { load: () => Promise<{ default: Component<Props> }>; props: Props; /** How tall it is. */ high?: string; /** How far off the page it is fetched. */ near?: string; /** In ms: it is fetched so long after the page is there, before anyone scrolls to it. */ early?: number; /** Fetched early, it is still put in only when somebody comes near: it draws with what the app draws with. */ waits?: boolean } = $props();
  let host: HTMLElement, Part = $state.raw<Component<Props> | null>(null);
  onMount(() => {
    const come = () => { watch.disconnect(); clearTimeout(own); void load().then((module) => { Part = module.default; }).catch(() => { /* (The page says all of it without its pictures.) */ }); };
    const watch = new IntersectionObserver(([one]) => { if (one.isIntersecting) come(); }, { rootMargin: near }), own = early ? setTimeout(() => { if (waits) void load().catch(() => {}); else come(); }, early) : undefined;
    watch.observe(host);
    return () => { watch.disconnect(); clearTimeout(own); };
  });
</script>

<div bind:this={host} style:min-height={high} use:comes>{#if Part}<div in:fadeIn={{ duration: 320 }}><Part {...props} /></div>{/if}</div>
