<script lang="ts" generics="Props extends Record<string, unknown>">
  // A part of the page that is fetched when it is about to be seen. Its place is kept for it, as tall as it is going to be,
  // so nothing under it moves when it comes.
  import { onMount, type Component } from "svelte";
  import { fadeIn } from "@stdlogits/logprob";

  let { load, props, high = "0px", near = "700px", early = false }: { load: () => Promise<{ default: Component<Props> }>; props: Props; /** How tall it is. */ high?: string; /** How far off the page it is fetched. */ near?: string; /** It is the first that is scrolled to, and comes before anyone does, once the page above it is there. */ early?: boolean } = $props();
  let host: HTMLElement, Part = $state.raw<Component<Props> | null>(null);
  onMount(() => {
    const come = () => { watch.disconnect(); clearTimeout(own); void load().then((module) => { Part = module.default; }).catch(() => { /* (The page says all of it without its pictures.) */ }); };
    const watch = new IntersectionObserver(([one]) => { if (one.isIntersecting) come(); }, { rootMargin: near }), own = early ? setTimeout(come, 1500) : undefined;
    watch.observe(host);
    return () => { watch.disconnect(); clearTimeout(own); };
  });
</script>

<div bind:this={host} style:min-height={high}>{#if Part}<div in:fadeIn={{ duration: 320 }}><Part {...props} /></div>{/if}</div>
