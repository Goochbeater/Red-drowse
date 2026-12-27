<script lang="ts">
  // The light of the homepage's first picture: a river from the page's left edge, one as long as the sentence is being
  // read, that parts among the words the model expected next, each stream as wide as the word's share. (Loaded after the
  // page's words, which stand where they are without it.)
  import River from "@stdlogits/drowse/webui/lib/river/River.svelte";
  import { fan, type Point } from "@stdlogits/drowse/webui/lib/river/courses";
  import { pictures, type Scene } from "@stdlogits/drowse/webui/lib/river/stage.svelte";

  export interface Place { key: string; p: number; x: number; y: number }
  let { from, knot, wide, words, picked, pointed }: { /** Where the river comes in, and where it parts. */ from: Point; knot: Point; wide: number; words: readonly Place[]; /** The word that is looked at. */ picked: string; /** Someone is choosing one. */ pointed: boolean } = $props();

  let scene = $state<Scene | null>(null);
  $effect(() => { pictures.take({ layers: 34, units: [10240, 0, 0] }); });
  const courses = $derived(fan({ key: "next", from, knot, wide, lights: 170_000, branches: words.map(({ key, p, x, y }) => ({ key, share: p, to: [x, y] as const, light: key === picked ? 1.3 : pointed ? 0.6 : 0.92 })) }));
  let first = true;
  $effect(() => { if (!scene || !words.length) return; scene.lay(courses, first ? { seconds: 1.6 } : { seconds: 0.45, swerve: 0 }); first = false; });
</script>

<!-- (It goes out over the figure's edges, so that no side of the river is cut.) -->
<River bind:scene edge={{ left: 0, top: 110, right: 0, bottom: 170 }} />
