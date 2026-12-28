<script lang="ts">
  // The way from a word of this app to the page of Standard Logits that explains it. Where a line has no room for it, only its
  // mark is left.
  import { Icon } from "@stdlogits/logprob";
  import { topicPage, type Topic } from "../standardLogits";

  let { topic, text, small = false }: { topic: Topic; text: string; small?: boolean } = $props();
</script>

<a class="about" class:small href={topicPage(topic)} target="_blank" rel="noopener" aria-label={small ? `${text}, on Standard Logits` : undefined} data-tip={small ? text : "On Standard Logits"}>{#if !small}{text}{/if}<Icon name={small ? "help" : "external"} size={small ? 16 : 13} /></a>

<style>
  .about { position: relative; display: inline-flex; align-items: center; gap: 5px; margin-left: 4px; color: var(--ink3); font: 500 14px/20px var(--text); text-decoration: none; white-space: nowrap; transition: color var(--fast) var(--ease); }
  .about::before { content: ""; position: absolute; inset: -11px -8px; }
  .small { vertical-align: -3px; }
  @media (hover: hover) { .about:hover { color: var(--ink); } }
</style>
