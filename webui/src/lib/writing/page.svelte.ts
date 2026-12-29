// The page that is written on together with a model that only goes on with a text: what stands on it, what is typed into
// it, and what the model is asked for from there. The loom holds the text and every other way it could have gone; what is
// typed is put into it a moment later, and always before the model goes on, so that it goes on from what is seen.
import { tick } from "svelte";
import { TOKENS, progress, stop, waiting, write, type Long } from "../loom/ways.svelte";
import { userFacingError } from "../runtime/userFacingError";
import { apiTree } from "../runtime/services";
import type { Option } from "../simple/word";
import { chatLog, genStatus } from "../stores/chat.svelte";
import { endBelow, loomNavigate, loomTree, refreshLoomTree } from "../stores/loom.svelte";
import { closeWordReading, simpleUi } from "../stores/mode.svelte";
import { samplingState } from "../stores/sampling.svelte";
import { registerTyped } from "../stores/savedConversations.svelte";
import { pushToast } from "../stores/toasts.svelte";
import { sendFork, sendGenerate, sendStop } from "../stores/ws.svelte";
import { replayIndex } from "../tokenRows";
import type { LoomNodeJSON } from "../types";
import { keeping, ready, rewritten, textOf, written, type Span } from "./spans";

/** How long after the last key what was typed is kept. */
const REST = 700, TYPED = "drowse.typed.v1";
/** How many tokens a length is, as the runtime is to be asked for it; none, for as many as the settings allow. */
const most = (long: Long): number | undefined => (Number.isFinite(TOKENS[long]) ? Math.min(TOKENS[long], samplingState.max_tokens) : undefined);

const below = (id: string): LoomNodeJSON[] => (loomTree.children_of.get(id) ?? []).flatMap((child) => loomTree.nodes.get(child) ?? []);
/** Only the beginning of what stands beside it in full, kept for an edit. */
const echoes = (node: LoomNodeJSON): boolean => { const own = node.raw_token_ids; return Boolean(own && node.parent_id && below(node.parent_id).some((one) => one.id !== node.id && (one.raw_token_ids?.length ?? 0) > own.length && own.every((id, i) => one.raw_token_ids![i] === id))); };
/** Nobody but the one who types has made it, or it can be had again: once the text has moved on nothing is lost with it. */
const loose = (node: LoomNodeJSON): boolean => !node.starred && !node.notes && (node.recipe === null || echoes(node));

class Page {
  /** The text, where it isn't in the loom yet. */
  private own = $state.raw<{ text: string; spans: Span[] } | null>(null);
  /** A word was taken for another: what stands there until the model has come as far. */
  private taken = $state.raw<{ from: string | null; text: string; spans: Span[] } | null>(null);
  /** The place whose ways on are looked at. The text ends there meanwhile. */
  fan = $state<string | null>(null);
  /** How much it writes at a time. */
  much = $state<Long>("long");
  /** Where someone is writing: from and to, when the caret has been put somewhere. */
  caret = $state.raw<{ from: number; to: number } | null>(null);
  /** Another word is looked at in the place of one. */
  trying = $state.raw<{ turn: number; token: number; text: string } | null>(null);
  /** What was taken back last, to be had again. */
  gone = $state<string | null>(null);
  /** After how many letters it was left off in the loom, for the page to be opened there. */
  opens: number | null = null;
  /** Who changed the text last. What was typed is there as it is typed; anything else is turned into. */
  last = $state<"you" | "model">("model");
  /** For what the model wrote, where the text was before it was asked. */
  private readonly before = new Map<string, string>();
  private left: string | null = null;
  /** What stood behind the place it goes on from now. It is another way from there, also where it was only typed. */
  private holds: string | null = null;
  private began = false;
  /** The way that stood here before all of them were looked at. */
  private seen: string | null = null;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<void> = Promise.resolve();

  /** The turns that stand on the page. */
  readonly turns = $derived.by(() => { const at = this.fan === null ? -1 : chatLog.turns.findIndex(({ nodeId }) => nodeId === this.fan); return at < 0 ? chatLog.turns : chatLog.turns.slice(0, at + 1); });
  readonly kept = $derived(written(this.turns));
  /** What was written last, on the way that is read. (What the app says after it isn't of the text.) */
  readonly end = $derived(chatLog.turns.findLast(({ role }) => role === "user" || role === "assistant") ?? null);
  readonly spans = $derived<readonly Span[]>(this.taken?.spans ?? this.own?.spans ?? this.kept);
  readonly text = $derived(textOf(this.spans));
  /** Something was typed that isn't in the loom yet. */
  readonly typed = $derived(this.own !== null);
  /** The model wrote what stands at the end, and nothing has been typed after it. */
  readonly wrote = $derived.by(() => { const turn = this.own || this.taken ? null : this.fan === null ? this.end : this.turns.at(-1); return turn?.generated && turn.nodeId && turn.role === "assistant" ? turn : null; });
  /** The ways that begin where the end of the text does (`wrote`): this one and the others. */
  readonly beside = $derived.by(() => { const node = loomTree.nodes.get(this.wrote?.nodeId ?? ""); return node?.parent_id ? below(node.parent_id).filter(({ recipe }) => recipe !== null) : []; });
  /** What the model has written from the end of the text on. */
  readonly on = $derived.by(() => { const end = this.fan ?? this.end?.nodeId; return end && !this.own ? below(end).filter(({ recipe }) => recipe !== null) : []; });
  /** The model has written nothing yet, on any way. */
  readonly fresh = $derived.by(() => { if (genStatus.active || this.taken) return false; for (const { recipe } of loomTree.nodes.values()) if (recipe !== null) return false; return true; });
  /** It is writing, or about to. */
  readonly busy = $derived(genStatus.active || this.taken !== null || (this.fan !== null && progress() !== null));

  // ---- typing --------------------------------------------------------------------------------------------------

  type(now: string): void {
    const was = this.text;
    if (now === was || genStatus.active) return;
    // (What was typed while it was being stopped comes first.)
    if (this.keys && now.startsWith(was)) { now = was + this.keys + now.slice(was.length); this.keys = ""; }
    this.fan = null;
    this.trying = null;
    this.gone = null;
    simpleUi.versus = null;
    this.last = "you";
    this.own = now === textOf(this.kept) ? null : { text: now, spans: rewritten(this.spans, was, now) };
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.settle(), REST);
  }
  /** Put what was typed into the loom. */
  settle(): Promise<void> {
    clearTimeout(this.soon);
    return (this.work = this.work.then(() => this.keep()).catch((error) => { pushToast(userFacingError(error, "What you typed could not be kept yet."), { kind: "error" }); }));
  }
  private async keep(): Promise<void> {
    const { own } = this, root = loomTree.root_id;
    if (!own || !root || genStatus.active) return;
    const was = chatLog.turns.flatMap(({ nodeId }) => loomTree.nodes.get(nodeId ?? "") ?? []), at = keeping(own.spans, written(chatLog.turns), root, (id) => { const node = loomTree.nodes.get(id); return node?.recipe === null && !below(id).length; });
    if (at.do === "edit") await apiTree.edit(at.node, at.text);
    else if (at.do === "go") await apiTree.navigate(at.to);
    else if (at.do === "graft") await apiTree.graft(at.under, at.pieces);
    // (What was only typed and stands there no longer isn't another way. It goes, back to where something else goes on.)
    if (at.do === "go" || at.do === "graft") {
      let gone: LoomNodeJSON | null = null;
      const stays = at.do === "go" ? at.to : at.under;
      for (let i = was.length - 1; i >= 0 && was[i].id !== stays && was[i].id !== this.holds && loose(was[i]) && below(was[i].id).every(({ id }) => id === gone?.id); i -= 1) gone = was[i];
      if (gone) await apiTree.delete(gone.id);
    }
    await refreshLoomTree(true);
    const next = this.own;
    this.own = !next || next === own ? null : { text: next.text, spans: rewritten(written(chatLog.turns), own.text, next.text) };
  }
  /** The window goes. What was typed a moment ago has no time left to be put into the loom: it waits here for the page to come back. */
  hides(): void {
    try { if (this.own && loomTree.root_id) sessionStorage.setItem(TYPED, JSON.stringify([loomTree.root_id, this.own.text])); else sessionStorage.removeItem(TYPED); } catch { /* (Then it is lost, as it was before.) */ }
  }
  returns(): void {
    try {
      const [root, text] = JSON.parse(sessionStorage.getItem(TYPED) ?? "[]") as [string?, string?];
      if (!root || typeof text !== "string" || root !== loomTree.root_id) return;
      sessionStorage.removeItem(TYPED);
      this.type(text);
    } catch { /* (Something else is kept there.) */ }
  }
  /** Another text is on the page. */
  forget(): void { clearTimeout(this.soon); this.own = null; this.taken = null; this.trying = null; this.fan = null; this.gone = null; this.caret = null; this.before.clear(); this.last = "model"; }

  // ---- what the model is asked for --------------------------------------------------------------------------------

  /** `from`: where the text was, and is again once this is taken back. */
  private ask(parent: string, from: string, more: { max_tokens?: number; seed?: number | null; steering?: string | null } = {}): Promise<void> {
    this.last = "model";
    this.gone = null;
    // (It stands at the end of what is written, once that is there.)
    this.caret = null;
    this.left = from;
    const max_tokens = most(this.much);
    return sendGenerate({ parent_node_id: parent, append_same_role: false, generate_seat: "assistant", raw: true, label: "more of the text", ...(max_tokens === undefined ? {} : { max_tokens }), ...more });
  }
  /** Go on from the end, or from a place before it: then what stands after that stays in the loom. */
  async go(at = this.text.length): Promise<void> {
    if (this.busy) return;
    const cutFrom = this.text.length, cut = this.text.slice(0, at), yours = at < this.text.length || this.spans.at(-1)?.by === "you", text = yours ? ready(cut) : cut;
    if (!text.trim()) return;
    simpleUi.versus = null;
    await this.settle();
    // (What stands after that place is had again by taking back what is written there now.)
    const was = this.fan ?? this.end?.nodeId;
    if (at < cutFrom) this.holds = was ?? null;
    this.type(text);
    this.last = "model";
    this.fan = null;
    await this.settle();
    this.holds = null;
    const end = this.own ? null : this.end?.nodeId;
    if (!end) return;
    await this.ask(end, at < cutFrom && was ? was : end);
  }
  /** End the text at a place before its end, to be written on from there. What stood behind that stays in the loom, and can be had again. */
  async cut(at: number): Promise<void> {
    if (this.busy) return;
    await this.settle();
    const was = this.end?.nodeId ?? null, text = this.text.slice(0, at);
    if (!was || !text.trim() || !this.text.slice(at).trim()) return;
    simpleUi.versus = null;
    this.holds = was;
    this.type(text);
    this.last = "model";
    await this.settle();
    this.holds = null;
    this.gone = was;
  }
  /** A text that was begun before there was anyone to go on with it. */
  async begin(text: string): Promise<void> { this.type(this.text + text); await this.go(); }
  /** Once more from the same place, by the same dice, with other steering than it was: null, as it is set now. */
  async steered(steering: string | null, source: LoomNodeJSON): Promise<void> {
    if (this.busy || !source.parent_id) return;
    await this.ask(source.parent_id, this.before.get(source.id) ?? source.parent_id, { ...(steering === null ? {} : { steering }), seed: source.recipe?.seed ?? source.recipe?.sampling?.seed ?? undefined, ...(source.recipe?.sampling?.max_tokens ? { max_tokens: source.recipe.sampling.max_tokens } : {}) });
  }
  /** Where a word ends that the caret stands in: nobody goes on from the middle of one. */
  get here(): number | null {
    const { caret, text } = this;
    if (!caret || caret.from !== caret.to || !text.slice(caret.to).trim()) return null;
    let at = caret.to;
    while (at > 0 && at < text.length && /[\p{L}\p{N}'’-]/u.test(text[at - 1]) && /[\p{L}\p{N}'’-]/u.test(text[at])) at += 1;
    return text.slice(0, at).trim() && text.slice(at).trim() ? at : null;
  }
  /** Write from the same place again. */
  async another(): Promise<void> {
    const node = loomTree.nodes.get(this.wrote?.nodeId ?? "");
    if (this.busy || !node?.parent_id) return;
    simpleUi.versus = null;
    await this.ask(node.parent_id, this.before.get(node.id) ?? node.parent_id);
  }
  /** Take back what it wrote last. It stays in the loom. */
  async back(): Promise<void> {
    const node = loomTree.nodes.get(this.wrote?.nodeId ?? "");
    if (this.busy || !node?.parent_id) return;
    const from = this.before.get(node.id);
    simpleUi.versus = null;
    this.last = "model";
    this.fan = null;
    await loomNavigate(from && loomTree.nodes.has(from) ? from : node.parent_id);
    this.gone = node.id;
  }
  /** And have it again. */
  async forth(): Promise<void> {
    const { gone } = this;
    if (this.busy || !gone || !loomTree.nodes.has(gone)) return;
    this.last = "model";
    this.fan = null;
    await loomNavigate(gone);
    this.gone = null;
  }
  async turn(to: LoomNodeJSON, held = false): Promise<void> { if (this.busy) return; if (!held) simpleUi.versus = null; this.last = "model"; this.gone = null; await loomNavigate(held ? to.id : endBelow(to.id)); }
  /** All the ways that begin where this one does. */
  async see(): Promise<void> {
    const node = loomTree.nodes.get(this.wrote?.nodeId ?? "");
    if (this.busy || !node?.parent_id) return;
    simpleUi.versus = null;
    this.last = "model";
    this.seen = node.id;
    this.fan = node.parent_id;
  }

  /** Several short ways on, one after another, to choose from. Whether they stand there in the end. */
  async several(count: number): Promise<boolean> {
    if (this.busy || !this.text.trim()) return false;
    if (this.spans.at(-1)?.by === "you") this.type(ready(this.text));
    simpleUi.versus = null;
    await this.settle();
    const end = this.fan ?? this.end?.nodeId;
    if (this.own || !end) return false;
    this.last = "model";
    this.gone = null;
    this.seen = null;
    this.fan = end;
    write([{ kind: "answer", parent: end }], count, "short");
    do await new Promise((next) => setTimeout(next, 60)); while (this.fan === end && this.busy);
    return this.fan === end;
  }
  /** Take one of them. */
  async choose(way: string): Promise<void> {
    if (progress()) { stop(true); await rested(); }
    this.last = "model";
    await loomNavigate(endBelow(way));
    this.fan = null;
  }
  /** Leave them where they are: the text ends where it did. */
  async leave(): Promise<void> {
    const { fan } = this;
    if (!fan) return;
    if (progress()) { stop(true); await rested(); }
    const to = this.seen ?? fan;
    this.last = "model";
    if (loomTree.active_node_id !== to) await loomNavigate(to);
    this.fan = null;
  }

  /** Take another word at a place, and go on from there. */
  async instead(turnIdx: number, tokenIdx: number, option: Pick<Option, "id" | "text">): Promise<void> {
    if (genStatus.active) { sendStop(); await rested(); }
    await this.settle();
    const turn = chatLog.turns[turnIdx], token = turn?.tokens?.[tokenIdx], raw = token ? replayIndex(token) : null;
    if (this.own || !turn?.nodeId || !token || raw === null) return;
    this.left = this.end?.nodeId ?? turn.nodeId;
    this.gone = null;
    const before = this.kept.slice(0, turnIdx), here = this.kept[turnIdx], left = turn.tokens!.slice(0, tokenIdx), text = textOf(before) + left.map((one) => one.text).join("");
    simpleUi.versus = null;
    // (A word of one's own is one's own: it isn't said to be the model's.)
    if (option.id === null) { const from = this.left; this.type(text + option.text); this.last = "model"; await this.settle(); const end = this.own ? null : this.end?.nodeId; if (end) await this.ask(end, from); return; }
    this.last = "model";
    this.fan = null;
    this.trying = null;
    this.began = false;
    this.caret = null;
    this.taken = { from: turn.nodeId, text: text + option.text, spans: [...before, ...(left.length ? [{ ...here, tokens: left, text: left.map((one) => one.text).join("") }] : []), { by: "model", text: option.text, tokens: null, turn: null, node: null }] };
    const maxTokens = most(this.much);
    try { await sendFork(turn.nodeId, raw, option.id, false, maxTokens === undefined ? {} : { maxTokens }); }
    catch (error) { this.taken = null; throw error; }
  }
  /** Something new is written: once it has a place, it is known what it is taken back to. And it has written as far as the word that was taken, or it isn't going to. */
  arrived(): void {
    const { taken } = this, now = this.end;
    if (this.left && genStatus.active && now?.nodeId && now.role === "assistant" && now.nodeId !== this.left) { this.before.set(now.nodeId, this.left); this.left = null; }
    if (!taken) return;
    this.began ||= genStatus.active;
    const last = now?.nodeId;
    if (last !== taken.from && textOf(this.kept).length >= taken.text.length || !genStatus.active && !waiting() && (this.began || last !== taken.from)) this.taken = null;
  }

  /** Someone types while it is writing: it stops, and what was typed goes after what it has written. */
  private keys = "";
  over(typed: string): void {
    if (this.keys) { this.keys += typed; return; }
    this.keys = typed;
    this.stop();
    void rested().then(() => { const { keys } = this; this.keys = ""; this.taken = null; if (keys) this.type(this.text + keys); });
  }
  stop(): void { if (this.fan && progress()) stop(true); else sendStop(); }
}
export const page = new Page();
registerTyped(() => page.settle());

/** Once nothing is being written any more. */
async function rested(): Promise<void> {
  for (const since = performance.now(); (genStatus.active || waiting()) && performance.now() - since < 4000;) await new Promise((next) => setTimeout(next, 16));
  await tick();
}
/** A reading is of a word as it was written: once that is gone, so is the reading. */
export function stillThere(): void {
  const at = simpleUi.reading;
  if (at && !page.spans.some((span) => span.turn === at.turnIdx && (span.tokens?.length ?? 0) > at.tokenIdx)) closeWordReading();
}
