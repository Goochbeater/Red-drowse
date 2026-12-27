<script lang="ts">
  // The earlier words it drew on (Drew.svelte), in the app: the model's own neurons by their labels, and each opens its page.
  import type { AttentionPart, TokenAttention } from "../../lib/attention";
  import { Named } from "../../lib/simple/named.svelte";
  import type { Look } from "../../lib/simple/word";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import type { UnitLabels } from "../../drawers/token/labels.svelte";
  import Drew from "./Drew.svelte";

  let { labels, ...rest }: {
    w: number; h: number; narrow: boolean; scene: Scene | null; read: TokenAttention | null; said: readonly boolean[]; loading: boolean; error: string | null; word: string;
    /** What is known of the neurons that are the model's own. */
    labels: UnitLabels;
    /** The words it drew on, for the chat to light. */
    onlook?: (list: readonly Look[] | null, depth: number) => void;
  } = $props();

  let needed = $state.raw<readonly AttentionPart[]>([]);
  const names = new Named(() => labels, () => needed);
  function name(part: AttentionPart, writes: boolean): string | null { const own = names.of(part.unit, part.kind, part.pole, writes); return own.sure ? own.text : null; }
</script>

<Drew {...rest} {name} onneed={(parts) => { needed = parts; }} onopen={openNeuron} />
