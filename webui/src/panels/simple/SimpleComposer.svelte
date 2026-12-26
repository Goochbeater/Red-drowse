<script lang="ts">
  // Floating frosted Simple composer: uses Pane field (::before blur for iOS Safari caret safety),
  // concentric inner button radii, upward auto-grow up to 4 lines, ArrowUp to edit the last user
  // message when empty, and active steering count badge.
  import { tick } from "svelte";
  import { Icon, Pane, expand } from "@stdlogits/logprob";
  import { depthTint, depthTint2, layerDepth } from "../../lib/charts/depth";
  import { parseUnit, unitTitle } from "../../lib/units";
  import { effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { patchSessionDefaults, samplingState, setSampling } from "../../lib/stores/sampling.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { removeSteerEntry, steerRack } from "../../lib/stores/steering.svelte";
  import { simpleUi } from "../../lib/stores/mode.svelte";

  let {
    value = $bindable(""),
    placeholder,
    contextLabel = null,
    onclearcontext,
    onsend,
    onstop,
    oneditlast,
  }: {
    value?: string;
    placeholder?: string;
    contextLabel?: string | null;
    onclearcontext?: () => void;
    onsend: (text: string) => void;
    onstop: () => void;
    oneditlast?: () => void;
  } = $props();

  let textareaEl: HTMLTextAreaElement | null = $state(null);

  const layerCount = $derived(sessionState.info?.architecture?.layers ?? 24);
  const canToggleThinking = $derived(
    Boolean(sessionState.info?.supports_thinking && sessionState.info?.thinking_is_optional === true && !effectiveRawMode()),
  );
  const thinkingOn = $derived(Boolean(samplingState.thinking));

  function toggleThinking(): void {
    const next = !thinkingOn;
    setSampling("thinking", next);
    void patchSessionDefaults({ thinking: next }).catch((e) => console.warn("[sampling] patch failed", e));
  }

  interface ComposerChip {
    key: string;
    label: string;
    detail: string;
    tint: string;
  }

  const activeChips = $derived.by((): ComposerChip[] => {
    const out: ComposerChip[] = [];
    for (const [key, entry] of steerRack.entries) {
      if (!entry.enabled) continue;
      if (entry.mode === "subspace") {
        const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
        const mag = steerRack.subspaceAlong;
        out.push({
          key,
          label: entry.label ?? bare,
          detail: entry.ablate ? "silenced" : `${mag >= 0 ? "+" : "−"}${Math.abs(mag).toFixed(2)}`,
          tint: "var(--tint)",
        });
      } else if (entry.mode === "manifold") {
        const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
        out.push({
          key,
          label: entry.label ?? bare,
          detail: entry.blend.toFixed(2),
          tint: "var(--tint)",
        });
      } else if (entry.mode === "unit") {
        const parsed = parseUnit(key);
        const depth = parsed ? layerDepth(parsed.layer, layerCount) : 0.5;
        const tint = parsed?.kind === "ov" || parsed?.kind === "head"
          ? (depthTint2(depth) ?? "var(--tint2)")
          : (depthTint(depth) ?? "var(--tint)");
        out.push({
          key,
          label: unitTitle(key),
          detail: entry.ablate ? "silenced" : `${entry.alpha >= 0 ? "+" : "−"}${Math.abs(entry.alpha).toFixed(1)}`,
          tint,
        });
      } else {
        out.push({
          key,
          label: key,
          detail: "",
          tint: "var(--tint)",
        });
      }
    }
    return out;
  });

  const activeSteerCount = $derived(activeChips.length + (steerRack.readOnlyRecipe ? 1 : 0));

  const resolvedPlaceholder = $derived(
    placeholder ?? (effectiveRawMode() ? "Write a prompt to continue…" : "Ask anything…"),
  );

  const canSend = $derived(value.trim().length > 0);

  function autoSize(): void {
    if (!textareaEl) return;
    textareaEl.style.height = "auto";
    const next = Math.min(116, Math.max(40, textareaEl.scrollHeight));
    textareaEl.style.height = `${next}px`;
  }

  $effect(() => {
    void value;
    void tick().then(autoSize);
  });

  export function focus(): void {
    textareaEl?.focus();
  }

  function submit(event?: Event): void {
    event?.preventDefault();
    if (genStatus.active) {
      onstop();
      return;
    }
    const text = value.trim();
    if (!text) return;
    value = "";
    onsend(text);
    void tick().then(autoSize);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!genStatus.active && canSend) submit();
      return;
    }
    if (event.key === "ArrowUp" && value.length === 0 && oneditlast) {
      event.preventDefault();
      oneditlast();
    }
  }

  function toggleSteer(): void {
    simpleUi.steerOpen = !simpleUi.steerOpen;
    if (simpleUi.steerOpen) {
      simpleUi.chatsOpen = false;
    }
  }
</script>

<Pane as="form" field radius="var(--r-pane)" pad="var(--s2)" class="composer-pane" onsubmit={submit}>
  {#if contextLabel}
    <div class="context-bar" transition:expand={{ duration: 180 }}>
      <span class="context-text">{contextLabel}</span>
      {#if onclearcontext}
        <button type="button" class="context-x" aria-label="Clear target" onclick={onclearcontext}>
          <Icon name="close" size={13} />
        </button>
      {/if}
    </div>
  {/if}

  {#if !simpleUi.steerOpen && (activeChips.length > 0 || steerRack.readOnlyRecipe)}
    <div class="steer-strip" transition:expand={{ duration: 180 }}>
      {#each activeChips as chip (chip.key)}
        <span class="mini-chip" style:--chip-tint={chip.tint}>
          <button
            type="button"
            class="mini-chip-open"
            onclick={toggleSteer}
          >
            <span>{chip.label}</span>
            {#if chip.detail}<span class="mini-chip-val">{chip.detail}</span>{/if}
          </button>
          <button
            type="button"
            class="mini-chip-x"
            aria-label={`Remove ${chip.label}`}
            onclick={() => removeSteerEntry(chip.key)}
          >
            <Icon name="close" size={11} />
          </button>
        </span>
      {/each}
      {#if steerRack.readOnlyRecipe}
        <span class="mini-chip">
          <button type="button" class="mini-chip-open" onclick={toggleSteer}>{steerRack.readOnlyRecipe}</button>
        </span>
      {/if}
    </div>
  {/if}

  <div class="composer-row">
    <button
      type="button"
      class="steer-btn"
      class:has-active={activeSteerCount > 0}
      aria-label={activeSteerCount > 0 ? `Steer (${activeSteerCount} active)` : "Steer"}
      aria-expanded={simpleUi.steerOpen}
      data-tip={simpleUi.steerOpen ? undefined : "Steer concepts or neurons"}
      onclick={toggleSteer}
    >
      <Icon name="sliders" size={16} />
      {#if activeSteerCount > 0}
        <span class="steer-count">{activeSteerCount}</span>
      {/if}
    </button>

    {#if canToggleThinking}
      <button
        type="button"
        class="think-btn"
        aria-pressed={thinkingOn}
        data-tip={thinkingOn ? "Thinking is on for the next reply" : "Let the model think before answering"}
        onclick={toggleThinking}
      >
        <span>Think</span>
      </button>
    {/if}

    <textarea
      bind:this={textareaEl}
      bind:value
      rows="1"
      placeholder={resolvedPlaceholder}
      aria-label="Message"
      onkeydown={onKeydown}
      oninput={autoSize}
    ></textarea>

    {#if genStatus.active}
      <button
        type="button"
        class="send-btn stop"
        aria-label="Stop reply"
        data-tip="Stop (Esc)"
        onclick={onstop}
      >
        <Icon name="stop" size={15} />
      </button>
    {:else}
      <button
        type="submit"
        class="send-btn"
        aria-label="Send message"
        disabled={!canSend}
      >
        <Icon name="arrowUp" size={17} />
      </button>
    {/if}
  </div>
</Pane>

<style>
  :global(.composer-pane) {
    display: grid;
    gap: var(--s1);
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
    padding: var(--pad);
    transition: box-shadow var(--fast) var(--ease);
  }
  :global(.composer-pane:focus-within) {
    box-shadow: 0 0 0 1.5px color-mix(in oklch, var(--tint) 36%, transparent);
  }
  .steer-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 2px var(--s2) 2px;
    overflow: hidden;
  }
  .mini-chip {
    display: inline-flex;
    align-items: center;
    height: 26px;
    padding: 0 3px 0 var(--s2);
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--chip-tint, var(--tint)) 16%, var(--wash));
    color: var(--ink);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .mini-chip-open {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 4px 0 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .mini-chip-val { color: var(--ink2); }
  .mini-chip-x {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink2);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .mini-chip-x:hover {
    background: var(--wash2);
    color: var(--ink);
  }
  .think-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 40px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-in);
    background: transparent;
    color: var(--ink2);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .think-btn:hover {
    background: var(--wash);
    color: var(--ink);
  }
  .think-btn[aria-pressed="true"] {
    background: color-mix(in oklch, var(--tint) 16%, var(--wash));
    color: var(--ink);
    font-weight: 500;
  }
  .think-btn:active { scale: 0.96; }
  .context-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    min-width: 0;
    padding: var(--s1) var(--s3) 0;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .context-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .context-x {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink3);
    cursor: pointer;
  }
  .context-x:hover { color: var(--ink); }

  .composer-row {
    display: flex;
    align-items: flex-end;
    gap: var(--s2);
  }

  .steer-btn {
    position: relative;
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 40px;
    height: 40px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-in);
    background: transparent;
    color: var(--ink2);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .steer-btn:hover, .steer-btn[aria-expanded="true"] {
    background: var(--wash);
    color: var(--ink);
  }
  .steer-btn.has-active {
    background: color-mix(in oklch, var(--tint) 16%, var(--wash));
    color: var(--ink);
  }
  .steer-btn:active { scale: 0.96; }
  .steer-count {
    font-weight: 500;
  }

  textarea {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 40px;
    max-height: 116px;
    padding: 9px var(--s1);
    border: 0;
    outline: 0;
    resize: none;
    background: transparent;
    color: var(--ink);
    font: var(--type-body);
    line-height: 22px;
  }
  textarea::placeholder { color: var(--ink3); }

  .send-btn {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--r-in);
    background: var(--ink);
    color: var(--paper);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .send-btn:hover:not(:disabled) { opacity: 0.88; }
  .send-btn:active:not(:disabled) { scale: 0.95; }
  .send-btn:disabled {
    background: var(--wash2);
    color: var(--ink3);
    opacity: 0.7;
    cursor: default;
  }
  .send-btn.stop {
    background: var(--ink);
    color: var(--paper);
  }

  @media (prefers-reduced-motion: reduce) {
    .steer-btn:active, .think-btn:active, .send-btn:active { scale: none; }
  }
  @media (max-width: 720px), (pointer: coarse) {
    textarea { font-size: 16px; }
    .steer-btn, .think-btn, .send-btn { height: 44px; min-width: 44px; }
  }
</style>
