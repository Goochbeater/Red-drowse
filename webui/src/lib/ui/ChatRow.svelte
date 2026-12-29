<script lang="ts">
  // One chat in a list of them, the same wherever chats are listed: what it looks like, its name, what is worth saying
  // about it and when it was, with a menu at the end. A new name, a color and the question before it goes take its place.
  import { tick, type Snippet } from "svelte";
  import { expand, fadeIn, stagger } from "@stdlogits/logprob";
  import { CONVERSATION_ACCENTS, type ConversationAccent, type SavedConversationSummary } from "../conversationLibrary";
  import HeaderMenu, { type MenuItem } from "./HeaderMenu.svelte";
  import { takes } from "./takes";
  import { ends } from "../../lib/ends";

  let { chat, about, at, today = Date.now(), i = 0, now = false, busy = false, disabled = false, draft = $bindable(null), more = [], noun = "chat", tag, onopen, onname, oncolor, ondelete }: {
    chat: SavedConversationSummary;
    /** What stands under its name. */
    about: string;
    /** The time that counts here: when it was last talked in, or begun. */
    at: number; today?: number;
    /** Its place in the list, for the order they come in. */
    i?: number;
    /** It is the one that is open. */
    now?: boolean; busy?: boolean; disabled?: boolean;
    /** The name being typed, and whose. */
    draft?: { id: string; name: string } | null;
    /** What else can be done with it, between its color and letting it go. */
    more?: MenuItem[];
    /** What it is called: a model that only goes on with what is written has texts. */
    noun?: "chat" | "text";
    tag?: Snippet;
    onopen: () => void; onname: (name: string) => void; oncolor: (accent: ConversationAccent) => void; ondelete: () => void;
  } = $props();

  let asks = $state<"color" | "delete" | null>(null);
  const time = $derived.by(() => { const then = new Date(at); return then.toDateString() === new Date(today).toDateString() ? then.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : then.toLocaleDateString([], { month: "short", day: "numeric" }); });
  const facts = $derived(about.split(" · "));
  const items = $derived<MenuItem[]>([{ label: "Rename", run: () => { draft = { id: chat.id, name: chat.name }; } }, { label: "Color", run: () => { asks = "color"; } }, ...more, { label: "Delete", run: () => { asks = "delete"; } }]);
  function named(): void {
    if (draft?.id !== chat.id) return;
    const next = draft.name.trim();
    draft = null;
    if (next && next !== chat.name) onname(next);
  }
  function held(node: HTMLInputElement): void { node.focus(); void tick().then(() => node.select()); }
  const leave = (event: KeyboardEvent, run: () => void) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); run(); } };
</script>

<li data-catch={now || busy ? "" : undefined} data-saved-conversation={chat.id} data-accent={chat.accent ?? "purple"} class:now class:busy in:fadeIn={{ delay: Math.min(stagger(i), 160), duration: 220 }} out:expand={{ duration: 200 }}>
  <div class="in">
    {#if draft?.id === chat.id}
      <form use:takes class="name" onsubmit={(event) => { event.preventDefault(); named(); }}><input use:held bind:value={draft.name} maxlength="120" aria-label="A name for this {noun}" onblur={named} onkeydown={(event) => leave(event, () => { draft = null; })} /></form>
    {:else if asks === "delete"}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div use:takes class="ask" role="group" aria-label="Delete this {noun}?" onkeydown={(event) => leave(event, () => { asks = null; })} in:fadeIn><span>Delete “{chat.name}”?</span><button type="button" class="dw-button" onclick={() => { asks = null; ondelete(); }}>Delete</button><button type="button" data-safe class="dw-quiet" onclick={() => { asks = null; }}>Keep it</button></div>
    {:else if asks === "color"}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div use:takes class="ask colors" role="group" aria-label="A color for this {noun}" onkeydown={(event) => leave(event, () => { asks = null; })} in:fadeIn>{#each CONVERSATION_ACCENTS as accent (accent)}<button type="button" data-accent={accent} aria-label={accent} aria-pressed={(chat.accent ?? "purple") === accent} onclick={() => { asks = null; oncolor(accent); }}><i></i></button>{/each}<button type="button" data-safe class="dw-quiet" onclick={() => { asks = null; }}>Done</button></div>
    {:else}
      <button type="button" class="open" {disabled} aria-current={now ? "true" : undefined} onclick={onopen}><i class="mark" aria-hidden="true"></i><b dir="auto" use:ends={chat.name}>{chat.name}</b><small>{#each facts as fact, n (n)}{n ? " " : ""}<span>{fact}</span>{/each}{@render tag?.()}</small><time datetime={new Date(at).toISOString()}>{time}</time></button>
      <span class="ends"><HeaderMenu groups={[{ items }]} label="More for “{chat.name}”" icon="more" bare /></span>
    {/if}
  </div>
</li>

<style>
  li { container-type: inline-size; position: relative; min-height: 60px; border-radius: 18px; list-style: none; transition: background-color var(--fast) var(--ease); }
  .now { background: var(--wash2); }
  .busy { background: color-mix(in oklab, var(--tint) 12%, var(--paper)); }
  .open { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 14px; align-items: center; width: 100%; min-height: 60px; padding: 8px 60px 8px 14px; border: 0; border-radius: 18px; background: none; color: var(--ink); text-align: start; cursor: pointer; }
  .open:disabled { cursor: default; }
  .mark { grid-row: 1 / 3; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
  b { overflow: hidden; font: 600 16.5px/23px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  small { grid-column: 2; overflow: hidden; color: var(--ink2); font: 500 14px/20px var(--text); }
  /* (A line breaks between two facts, and the dot between them goes with the break: it is cut off at the edge.) */
  small { --dot: 10px; margin-left: calc(-1 * var(--dot)); clip-path: inset(0 0 0 var(--dot)); }
  small span { position: relative; display: inline-block; margin-left: var(--dot); }
  small span::before { content: "·"; position: absolute; right: calc(100% + 5px); }
  time { grid-column: 3; grid-row: 1 / 3; color: var(--ink3); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  .ends { position: absolute; inset-block: 0; right: 10px; display: flex; align-items: center; }
  .name, .ask { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 60px; padding: 8px 14px; box-sizing: border-box; }
  .name input { width: 100%; height: 44px; padding: 0 14px; border: 0; border-radius: 14px; outline: 0; background: var(--wash2); color: var(--ink); font: 500 16.5px/24px var(--text); }
  .now .name input { background: var(--paper); }
  .ask > span { flex: 1; min-width: 200px; color: var(--ink); font: 500 15.5px/22px var(--text); }
  .ask .dw-quiet { background: color-mix(in oklab, var(--tint) 12%, transparent); }
  .colors { gap: 4px; }
  .colors button:not(.dw-quiet) { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; }
  .colors i { width: 22px; height: 22px; border-radius: 50%; background: var(--accent); }
  .colors [aria-pressed="true"] { background: var(--wash2); }
  .now .colors [aria-pressed="true"] { background: var(--paper); }
  .colors .dw-quiet { margin-left: auto; }
  @media (hover: hover) { li:not(.now, .busy):hover { background: color-mix(in oklab, var(--tint) 9%, transparent); } }
  /* (Where it is narrow, a name has the whole line, two if it needs them, and the time stands under it.) */
  @container (max-width: 560px) {
    .open { column-gap: 12px; padding-right: 48px; }
    .ends { right: 4px; }
    b { grid-column: 2 / 4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; white-space: normal; overflow-wrap: anywhere; text-wrap: pretty; }
    time { grid-row: 2; align-self: start; }
    .ask > span { flex-basis: 100%; }
    .colors { flex-wrap: nowrap; gap: 0; }
    .colors button:not(.dw-quiet) { flex: 0 1 44px; min-width: 0; }
  }
</style>
