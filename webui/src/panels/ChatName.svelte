<script lang="ts">
  // The name of the chat that is open. A press lets one change it: Enter or a press elsewhere keeps the new one, Escape the old.
  import { tick } from "svelte";
  import { conversationLibrary, notifyConversationLibraryChanged, savedConversationState } from "../lib/stores/savedConversations.svelte";
  import { ends } from "../lib/ends";
  import { pushToast } from "../lib/stores/toasts.svelte";

  let { name, lines = 1 }: { name: string; /** How many lines it may take. */ lines?: 1 | 2 } = $props();

  let editing = $state(false), draft = $state("");
  // (Its text is there a moment after the field is.)
  const all = (node: HTMLInputElement) => { node.focus(); void tick().then(() => node.select()); };
  function start(): void { draft = savedConversationState.activeName ?? name; editing = true; }
  async function keep(): Promise<void> {
    if (!editing) return;
    editing = false;
    const id = savedConversationState.activeId, next = draft.trim();
    if (!id || !next || next === savedConversationState.activeName) return;
    try {
      savedConversationState.activeName = (await conversationLibrary.update(id, { name: next })).name;
      await notifyConversationLibraryChanged();
    } catch { pushToast("Could not rename this chat.", { kind: "error" }); }
  }
</script>

{#if editing}
  <form class:thick={lines === 2} onsubmit={(event) => { event.preventDefault(); void keep(); }}>
    <input type="text" use:all bind:value={draft} aria-label="Rename chat" maxlength="120" autocomplete="off" onblur={() => void keep()} onkeydown={(event) => { if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); editing = false; } }} />
  </form>
{:else if savedConversationState.activeId}
  <button type="button" class:thick={lines === 2} aria-label="Rename “{name}”" onclick={start}><span style:-webkit-line-clamp={lines} style:line-clamp={lines} use:ends={name}>{name}</span></button>
{:else}<span class="still" class:thick={lines === 2} style:-webkit-line-clamp={lines} style:line-clamp={lines} use:ends={name}>{name}</span>{/if}

<style>
  button, input { min-width: 0; border: 0; border-radius: 20px; font: 500 15px/20px var(--text); }
  button { padding: 10px 14px; background: transparent; color: var(--ink3); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  span { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
  form { min-width: 0; flex: 0 1 280px; }
  input { box-sizing: border-box; width: 100%; height: 40px; padding: 0 14px; background: var(--wash2); color: var(--ink); }
  .still { min-width: 0; color: var(--ink); font: var(--type-control); }
  /* (Beside the path it is a heading: it stands on the line of what is under it.) */
  button.thick { margin: -6px -10px; padding: 6px 10px; border-radius: 12px; color: var(--ink); font: var(--type-control); }
  form.thick { flex: 1; margin: -6px -10px; }
  .thick input { height: 32px; padding: 0 10px; border-radius: 12px; font: var(--type-control); }
  @media (hover: hover) { button:hover { background: var(--wash2); color: var(--ink); } }
  @media (pointer: coarse) { button.thick { padding-block: 10px; margin-block: -10px; } .thick input { height: 40px; font-size: 16px; } }
</style>
