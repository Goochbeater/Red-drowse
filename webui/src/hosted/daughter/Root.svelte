<script lang="ts">
  // What /daughter mounts where the site's pages go: nothing of its own, since the page stands beside them (ui/passage.ts).
  import { onMount } from "svelte";
  import { open } from "../ui/passage";
  // (And what the document showed until now goes: its petals as the page's own come in, and its paper once the page has put down its.)
  onMount(() => {
    const first = document.getElementById("daughter-first"), paper = document.getElementById("daughter-paper");
    void open();
    if (!first || !paper) return;
    const wait = setInterval(() => {
      if (!document.querySelector(".daughter")) return;
      if (!first.classList.contains("goes")) { first.classList.add("goes"); setTimeout(() => first.remove(), 1100); }
      if (!document.documentElement.hasAttribute("data-daughter")) return;
      clearInterval(wait);
      paper.remove();
    }, 30);
  });
</script>
