<script lang="ts">
  // Word Reading panel: four clear views of how the model chose any word in a reply:
  //   1. Instead (Logits): probability bars, click any alternative to replace and branch.
  //   2. Layers (J-lens / S-lens + R-lens): depth-ramp column with uncertain early-layer folding.
  //   3. Neurons: MLP (first ramp) + OV attention neurons on gated models (second ramp) with
  //      Neuron Lens labels and inline continuous steering.
  //   4. Attention: cubic Bezier sweep diagram + gated channel lanes.
  // Holds the previous reading rendered while the next token's anatomy replays (zero skeleton flash).
  import { onDestroy, onMount } from "svelte";
  import { Icon, IconButton, Pane, Tabs, ease, expand, paneIn, reducedMotion, sheetIn } from "@stdlogits/logprob";
  import type { TransitionConfig } from "svelte/transition";
  import type {
    AnatomyLayer,
    AnatomyUnit,
    ChatTurn,
    TokenAnatomy,
    TokenScore,
    UnitLabelJSON,
  } from "../../lib/types";
  import { depthTint, depthTint2, layerDepth } from "../../lib/charts/depth";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import { UNIT_PUSH_MAX, canPush, type UnitKind } from "../../lib/unitTerms";
  import {
    formatContribution,
    pickCell,
    unitShort,
  } from "../../drawers/token/anatomy";
  import { formatP } from "../../drawers/token/layers";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { cachedTokenAnatomy, cachedTokenReadout } from "../../lib/runtime/tokenReadoutCache";
  import { unitReadsAvailable } from "../../lib/runtime/contracts";
  import { runtimeClient } from "../../lib/runtime/client";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import { replayIndex } from "../../lib/tokenRows";
  import { effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { samplingState } from "../../lib/stores/sampling.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";
  import { loomRegenerateNode } from "../../lib/stores/loom.svelte";
  import { sendFork, sendTextFork } from "../../lib/stores/ws.svelte";
  import {
    closeWordReading,
    openWordReading,
    simpleUi,
    type ReadingTab,
  } from "../../lib/stores/mode.svelte";
  import { formatTokenDisplay, glideReplacementWord } from "../../lib/simple/wordReplace";
  import TokenStrand from "./TokenStrand.svelte";
  import AttentionView, { type GatedChannelRow } from "./AttentionView.svelte";

  /** Extended anatomy fields produced by hybrid / gated runtimes (optional on older servers). */
  type ExtendedAnatomyUnit = Omit<AnatomyUnit, "kind"> & { kind: "mlp" | "head" | "ov" };
  type ExtendedAnatomyLayer = AnatomyLayer & {
    mixer?: "attention" | "deltanet";
    gated_mixer?: boolean;
    ov?: ExtendedAnatomyUnit[];
  };
  type ExtendedAnatomy = Omit<TokenAnatomy, "layers" | "units"> & {
    layers: ExtendedAnatomyLayer[];
    units: ExtendedAnatomyUnit[];
  };

  let {
    turn,
    turnIdx,
    tokenIdx,
    channel = "response",
    sheet = false,
    shiftXOnClose = 0,
    onbeforefork,
  }: {
    turn: ChatTurn;
    turnIdx: number;
    tokenIdx: number;
    channel?: "response" | "thinking";
    sheet?: boolean;
    shiftXOnClose?: number;
    onbeforefork?: () => void;
  } = $props();

  let wrapEl: HTMLElement | null = $state(null);
  let customInputEl: HTMLInputElement | null = $state(null);

  const tokens = $derived<readonly TokenScore[]>(
    channel === "thinking" ? (turn?.thinkingTokens ?? []) : (turn?.tokens ?? []),
  );
  const clampedIdx = $derived(Math.max(0, Math.min(tokens.length - 1, tokenIdx)));
  const token = $derived<TokenScore | null>(tokens[clampedIdx] ?? null);
  const nodeId = $derived(turn?.nodeId ?? null);
  const rawIndex = $derived(token ? replayIndex(token) : null);
  const layerCount = $derived(sessionState.info?.architecture?.layers ?? 24);
  const supportsUnits = $derived(unitReadsAvailable(runtimeClient));

  const TAB_OPTIONS: { value: ReadingTab; label: string }[] = [
    { value: "instead", label: "Instead" },
    { value: "layers", label: "Layers" },
    { value: "neurons", label: "Neurons" },
    { value: "attention", label: "Attention" },
  ];

  // Previous reading held while the next token's anatomy loads (no grey skeleton flash).
  let anatomy = $state.raw<ExtendedAnatomy | null>(null);
  let fallbackLens = $state.raw<Array<{ layer: number; depth: number; topToken: string; p: number }> | null>(null);
  let loading = $state(false);
  let loadError = $state<string | null>(null);
  let fetchSerial = 0;
  let fetchedKey = "";
  let fetchDebounce: ReturnType<typeof setTimeout> | null = null;
  let lastFetchStartedMs = 0;

  let customWord = $state("");
  let earlyExpanded = $state(false);
  let expandedLayer = $state<number | null>(null);
  let expandedUnit = $state<string | null>(null);
  let unitFilter = $state<"all" | "mlp" | "ov" | "head">("all");

  const unitLabels = new UnitLabels();
  const sparseAlts = $derived((token?.topAlts?.length ?? 0) <= 1);

  onMount(() => {
    if (!sheet) return;
    const opener = focusOpener();
    if (wrapEl) (tabStops(wrapEl)[0] ?? wrapEl).focus({ preventScroll: true });
    return () => {
      returnFocus(opener, null, wrapEl);
    };
  });

  // Trigger anatomy (or fallback lens readout) once per token when on Layers, Neurons, Attention,
  // or when Instead has <= 1 saved top-p candidate so full-vocabulary runner-ups can populate.
  // Rapidly scrubbing the TokenStrand debounces by 110ms so only the settled token replays on GPU.
  $effect(() => {
    const tab = simpleUi.readingTab;
    const nid = nodeId;
    const ridx = rawIndex;
    const raw = effectiveRawMode();
    const needRunnerUps = tab === "instead" && sparseAlts && supportsUnits;
    if ((tab === "instead" && !needRunnerUps) || !nid || ridx === null) return;
    const modeTag = supportsUnits ? "anatomy" : (tab === "layers" ? "lens" : "none");
    if (modeTag === "none") {
      loading = false;
      return;
    }
    const key = `${modeTag}:${nid}:${ridx}:${raw ? 1 : 0}`;
    if (key === fetchedKey) return;

    if (fetchDebounce !== null) {
      clearTimeout(fetchDebounce);
      fetchDebounce = null;
    }

    const startFetch = () => {
      fetchedKey = key;
      const serial = ++fetchSerial;
      lastFetchStartedMs = performance.now();
      loading = true;
      loadError = null;
      if (supportsUnits) {
        cachedTokenAnatomy(nid, ridx, { k: 8, units: 12, patterns: 6, steered: true, raw })
          .then((res) => {
            if (serial !== fetchSerial) return;
            const next = (res.measurements.anatomy ?? null) as ExtendedAnatomy | null;
            if (next) {
              anatomy = next;
              const wantUnits: { unit: string }[] = [...next.units];
              for (const l of next.layers) {
                for (const u of l.ov ?? []) wantUnits.push(u);
              }
              unitLabels.want(wantUnits);
            }
            loading = false;
          })
          .catch((err) => {
            if (serial !== fetchSerial) return;
            fetchedKey = "";
            loading = false;
            loadError = userFacingError(err, "Could not read this word right now.");
          });
      } else if (tab === "layers") {
        cachedTokenReadout("lens", nid, ridx, { topK: 8, steered: true, raw, layers: "all" })
          .then((res) => {
            if (serial !== fetchSerial) return;
            const rows = res.measurements.instruments.lens?.readout?.layers ?? [];
            fallbackLens = rows.map((row) => ({
              layer: row.layer,
              depth: layerDepth(row.layer, Math.max(1, layerCount - 1)) ?? 0,
              topToken: row.tokens[0]?.token ?? "",
              p: row.tokens[0] ? Math.exp(row.tokens[0].logprob) : 0,
            }));
            loading = false;
          })
          .catch((err) => {
            if (serial !== fetchSerial) return;
            fetchedKey = "";
            loading = false;
            loadError = userFacingError(err, "Layer readings are not installed for this model.");
          });
      }
    };

    const rapidStep = performance.now() - lastFetchStartedMs < 240;
    if (rapidStep) {
      fetchDebounce = setTimeout(startFetch, 110);
    } else {
      startFetch();
    }
  });

  onDestroy(() => {
    fetchSerial += 1;
    if (fetchDebounce !== null) clearTimeout(fetchDebounce);
  });

  // ---- Instead (Logits) candidates ------------------------------------------------------------
  interface Candidate {
    id: number | null;
    text: string;
    p: number;
    chosen: boolean;
  }

  const chosenProb = $derived.by((): number | null => {
    if (token?.logprob != null && Number.isFinite(token.logprob)) return Math.exp(token.logprob);
    if (anatomy && anatomy.token.raw_index === rawIndex) return anatomy.token.probability;
    return null;
  });

  const candidateData = $derived.by((): { items: Candidate[]; fromFullVocab: boolean } => {
    if (!token) return { items: [], fromFullVocab: false };
    const list: Candidate[] = [];
    const seen = new Set<string>();
    if (token.topAlts && token.topAlts.length > 0) {
      for (const alt of token.topAlts) {
        const p = Math.exp(alt.logprob);
        const chosen =
          (token.tokenId != null && alt.id != null && alt.id === token.tokenId) ||
          (alt.id == null && alt.text === token.text);
        seen.add(alt.id != null ? `id:${alt.id}` : `txt:${alt.text}`);
        list.push({ id: alt.id ?? null, text: alt.text, p, chosen });
      }
    }
    let fromFullVocab = false;
    if (list.length <= 1 && anatomy && anatomy.token.raw_index === rawIndex) {
      const finalR = anatomy.layers.at(-1)?.reads_as?.r;
      if (finalR && finalR.absent === null && finalR.tokens.length > 1) {
        for (const t of finalR.tokens) {
          const idKey = `id:${t.token_id}`;
          const txtKey = `txt:${t.token}`;
          if (seen.has(idKey) || seen.has(txtKey)) continue;
          const chosen =
            (token.tokenId != null && t.token_id === token.tokenId) ||
            (token.tokenId == null && t.token === token.text);
          seen.add(idKey);
          seen.add(txtKey);
          list.push({ id: t.token_id, text: t.token, p: t.value, chosen });
          fromFullVocab = true;
        }
      }
    }
    const hasChosen = list.some((c) => c.chosen);
    if (!hasChosen) {
      const p = chosenProb ?? 0;
      list.unshift({ id: token.tokenId ?? null, text: token.text, p, chosen: true });
    }
    return {
      items: list.sort((a, b) => b.p - a.p).slice(0, 10),
      fromFullVocab,
    };
  });

  const candidates = $derived(candidateData.items);
  const maxCandP = $derived(Math.max(0.05, ...candidates.map((c) => c.p)));

  async function pickAlternative(cand: Candidate, fromEl: HTMLElement): Promise<void> {
    const targetNodeId = nodeId;
    const targetRawIndex = rawIndex;
    if (!targetNodeId || targetRawIndex === null || genStatus.active || cand.chosen) return;
    const targetEl = document.querySelector<HTMLElement>(
      `[data-simple-tok="${turnIdx}:${channel}:${clampedIdx}"]`,
    );
    const labelEl = fromEl.querySelector<HTMLElement>(".cand-text") ?? fromEl;
    glideReplacementWord(labelEl, targetEl, cand.text, shiftXOnClose);
    onbeforefork?.();
    if (cand.id !== null) {
      await sendFork(targetNodeId, targetRawIndex, cand.id);
    } else {
      await sendTextFork(targetNodeId, targetRawIndex, cand.text);
    }
  }

  async function submitCustomWord(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const rawWord = customWord;
    const targetNodeId = nodeId;
    const targetRawIndex = rawIndex;
    const origText = token?.text ?? "";
    if (!rawWord.trim() || !targetNodeId || targetRawIndex === null || genStatus.active) return;
    // Preserve leading space when replacing a word-initial token with a plain word.
    const word =
      origText.startsWith(" ") && !rawWord.startsWith(" ") && !/^[.,!?;:)'"\]]/.test(rawWord)
        ? ` ${rawWord}`
        : rawWord;
    const targetEl = document.querySelector<HTMLElement>(
      `[data-simple-tok="${turnIdx}:${channel}:${clampedIdx}"]`,
    );
    glideReplacementWord(customInputEl, targetEl, word, shiftXOnClose);
    customWord = "";
    onbeforefork?.();
    await sendTextFork(targetNodeId, targetRawIndex, word);
  }

  // ---- Layers view (S-lens early, R-lens late, uncertain early fold) -------------------------
  interface LayerDisplayRow {
    layer: number;
    depth: number;
    tokens: { text: string; faint: boolean; family: "R" | "S"; tip: string }[];
    scoreLabel: string;
    barShare: number;
    uncertain: boolean;
    sourceTag: "S" | "R" | "S·R" | "none";
    attnToken: string | null;
    mlpToken: string | null;
  }

  const layerRows = $derived.by((): LayerDisplayRow[] => {
    if (anatomy && anatomy.layers.length > 0) {
      return anatomy.layers.map((row) => {
        const cell = pickCell(row.reads_as);
        const topR = row.reads_as.r.tokens[0];
        const topS = row.reads_as.s.tokens[0];
        const hasS = row.reads_as.s.absent === null && row.reads_as.s.tokens.length > 0;
        const hasR = row.reads_as.r.absent === null && row.reads_as.r.tokens.length > 0;
        const primary = cell.tokens[0];
        let barShare = 0;
        let scoreLabel = "";
        let uncertain = false;
        if (primary?.family === "R" && topR) {
          barShare = Math.max(0.04, Math.min(1, topR.value));
          scoreLabel = formatP(topR.value);
          uncertain = topR.value < 0.03 && !hasS;
        } else if (primary?.family === "S" && topS) {
          barShare = Math.max(0.06, Math.min(1, topS.value / 12));
          scoreLabel = `z ${topS.value.toFixed(1)}`;
          uncertain = topS.value < 2.2;
        } else {
          uncertain = true;
        }
        const attnCell = pickCell(row.attention);
        const mlpCell = pickCell(row.mlp);
        const sourceTag: LayerDisplayRow["sourceTag"] =
          row.reads_as.s.weight > 0 && row.reads_as.r.weight > 0 && hasS && hasR ? "S·R"
            : primary?.family === "S" ? "S"
            : primary?.family === "R" ? "R"
            : "none";
        return {
          layer: row.layer,
          depth: row.depth,
          tokens: cell.tokens.map((t) => ({ text: formatTokenDisplay(t.token), faint: t.faint, family: t.family, tip: t.tip })),
          scoreLabel,
          barShare,
          uncertain,
          sourceTag,
          attnToken: attnCell.tokens[0] ? formatTokenDisplay(attnCell.tokens[0].token) : null,
          mlpToken: mlpCell.tokens[0] ? formatTokenDisplay(mlpCell.tokens[0].token) : null,
        };
      });
    }
    if (fallbackLens && fallbackLens.length > 0) {
      return fallbackLens.map((row) => ({
        layer: row.layer,
        depth: row.depth,
        tokens: row.topToken ? [{ text: formatTokenDisplay(row.topToken), faint: false, family: "R", tip: formatP(row.p) }] : [],
        scoreLabel: formatP(row.p),
        barShare: Math.max(0.04, Math.min(1, row.p)),
        uncertain: row.p < 0.03,
        sourceTag: "R",
        attnToken: null,
        mlpToken: null,
      }));
    }
    return [];
  });

  /** Fold contiguous uncertain early layers into a single quiet disclosure row. */
  const earlyFoldCount = $derived.by(() => {
    let count = 0;
    for (const row of layerRows) {
      if (!row.uncertain) break;
      count += 1;
    }
    return count >= 3 && count < layerRows.length ? count : 0;
  });

  const lensProvenance = $derived.by((): string | null => {
    if (!anatomy) return fallbackLens ? "Read by R-lens" : null;
    const hasS = anatomy.binding.sources.S !== null;
    const hasR = anatomy.binding.sources.R !== null;
    if (hasS && hasR) return "Early layers read by S-lens, late layers by R-lens";
    if (hasR) return "Read by R-lens";
    if (hasS) return "Read by S-lens";
    return "No layer lens is installed for this model";
  });

  // ---- Neurons view (MLP + OV on gated models, Heads on ungated models) ----------------------
  const hasGatedMixer = $derived(
    Boolean(
      anatomy?.layers.some((l) => l.gated_mixer || (l.ov && l.ov.length > 0)) ||
        anatomy?.units.some((u) => /^L\d+\/ov\d+$/.test(u.unit)),
    ),
  );
  const hasDeltaNet = $derived(
    Boolean(
      anatomy?.layers.some((l) => l.mixer === "deltanet" || l.heads?.some((h) => /^L\d+\/V\d+$/.test(h.unit))) ||
        anatomy?.units.some((u) => /^L\d+\/V\d+$/.test(u.unit)),
    ),
  );

  interface NeuronDisplayRow {
    unit: string;
    short: string;
    kind: "mlp" | "ov" | "head";
    layer: number;
    index: number;
    contribution: number;
    share: number;
    pole: "+" | "-" | null;
    activation: number | null;
    overScale: number | null;
    labelText: string | null;
    labelTip: string | null;
    labelUrl: string | null;
    weak: boolean;
    lentFrom: string | null;
  }

  const neuronRows = $derived.by((): NeuronDisplayRow[] => {
    if (!anatomy) return [];
    const byLayer = new Map(anatomy.layers.map((l) => [l.layer, l]));
    const combined: ExtendedAnatomyUnit[] = [...anatomy.units];
    // Include top OV channels on gated models if they weren't already in top cross-layer units.
    if (hasGatedMixer) {
      const seen = new Set(combined.map((u) => u.unit));
      const extraOv: ExtendedAnatomyUnit[] = [];
      for (const l of anatomy.layers) {
        for (const u of l.ov ?? []) {
          if (!seen.has(u.unit)) extraOv.push(u);
        }
      }
      extraOv.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
      combined.push(...extraOv.slice(0, 8));
    }
    const filtered = combined.filter((u) => {
      if (unitFilter === "all") return hasGatedMixer ? (u.kind === "mlp" || u.kind === "ov") : true;
      return u.kind === unitFilter;
    });
    filtered.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
    const sliced = filtered.slice(0, 14);
    const peak = Math.max(1e-6, ...sliced.map((u) => Math.abs(u.contribution)));
    return sliced.map((u) => {
      const row = byLayer.get(u.layer);
      const pool = u.kind === "mlp" ? row?.neurons : u.kind === "ov" ? row?.ov : row?.heads;
      const own = pool?.find((item) => item.unit === u.unit);
      const activation = u.activation ?? own?.activation ?? null;
      const overScale = u.activation_over_scale ?? own?.activation_over_scale ?? null;
      const pole: "+" | "-" | null =
        u.kind === "head" ? null
          : activation !== null && activation !== 0 ? (activation > 0 ? "+" : "-")
          : u.contribution >= 0 ? "+" : "-";
      const lbl = unitLabels.label(u.unit, u.kind as UnitKind, pole);
      const raw: UnitLabelJSON | null = unitLabels.rawRow(u.unit, u.kind as UnitKind, pole);
      const conf = Math.max(
        typeof raw?.writes_conf === "number" ? raw.writes_conf : 0,
        typeof raw?.fires_conf === "number" ? raw.fires_conf : 0,
        typeof raw?.attends_conf === "number" ? raw.attends_conf : 0,
      );
      return {
        unit: u.unit,
        short: unitShort(u.unit),
        kind: u.kind,
        layer: u.layer,
        index: u.index,
        contribution: u.contribution,
        share: Math.abs(u.contribution) / peak,
        pole,
        activation,
        overScale,
        labelText: lbl?.text ?? null,
        labelTip: lbl?.tip ?? null,
        labelUrl: typeof raw?.url === "string" ? raw.url : null,
        weak: conf > 0 && conf < 50,
        lentFrom: typeof raw?.labelled_on === "string" ? raw.labelled_on : null,
      };
    });
  });

  const gatedChannels = $derived.by((): GatedChannelRow[] => {
    if (!anatomy || !hasGatedMixer) return [];
    const list: GatedChannelRow[] = [];
    for (const l of anatomy.layers) {
      for (const u of l.ov ?? []) {
        list.push({
          unit: u.unit,
          layer: u.layer,
          index: u.index,
          contribution: u.contribution,
          activation: u.activation,
        });
      }
    }
    return list.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, 8);
  });

  function unitSteeringState(unit: string): { active: boolean; ablate: boolean; alpha: number } {
    const entry = steerRack.entries.get(unit);
    if (!entry || entry.mode !== "unit" || !entry.enabled) {
      return { active: false, ablate: false, alpha: 0 };
    }
    return { active: true, ablate: entry.ablate, alpha: entry.alpha };
  }

  function onNeuronSlider(unit: string, value: number): void {
    if (Math.abs(value) < 0.05) {
      setUnitTerm(unit, null);
    } else {
      setUnitTerm(unit, { ablate: false, alpha: Math.round(value * 10) / 10 });
    }
  }

  function toggleSilenceUnit(unit: string): void {
    const cur = unitSteeringState(unit);
    if (cur.active && cur.ablate) setUnitTerm(unit, null);
    else setUnitTerm(unit, { ablate: true, alpha: 1 });
  }

  async function tryOnReply(): Promise<void> {
    if (!nodeId || genStatus.active) return;
    onbeforefork?.();
    await loomRegenerateNode(nodeId, 1);
  }

  const strandTint = $derived.by(() => {
    if (simpleUi.readingTab === "neurons" && unitFilter === "ov") return "var(--late2)";
    if (anatomy?.units[0]) {
      const top = anatomy.units[0];
      const d = layerDepth(top.layer, Math.max(1, layerCount - 1));
      return (top.kind === "ov" ? depthTint2(d) : depthTint(d)) ?? "var(--tint)";
    }
    return "var(--tint)";
  });
  function enterReading(node: Element) {
    return sheet ? sheetIn(node, { duration: 280 }) : paneIn(node, { duration: 280 });
  }

  function leaveReading(_node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 };
    if (sheet) {
      return {
        duration: 180,
        easing: ease,
        css: (t, u) => `opacity: ${t}; transform: translateY(${u * 26}px)`,
      };
    }
    return {
      duration: 160,
      easing: ease,
      css: (t, u) => `opacity: ${t}; transform: translateY(${u * 6}px) scale(${0.98 + 0.02 * t})`,
    };
  }

  function onPanelKeydown(event: KeyboardEvent): void {
    if (sheet && wrapEl) containTab(event, wrapEl);
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.closest(".strand"))) return;
    if (event.key === "ArrowLeft" && clampedIdx > 0) {
      event.preventDefault();
      openWordReading(turnIdx, clampedIdx - 1, { channel, tab: simpleUi.readingTab, step: true });
    } else if (event.key === "ArrowRight" && clampedIdx < tokens.length - 1) {
      event.preventDefault();
      openWordReading(turnIdx, clampedIdx + 1, { channel, tab: simpleUi.readingTab, step: true });
    }
  }

  function jumpToOvNeuron(unit: string): void {
    simpleUi.readingTab = "neurons";
    unitFilter = "ov";
    expandedUnit = unit;
  }
</script>

<div
  bind:this={wrapEl}
  class="reading-wrap"
  class:is-sheet={sheet}
  role={sheet ? "dialog" : "region"}
  aria-modal={sheet ? "true" : undefined}
  aria-label="How this word was chosen"
  tabindex="-1"
  onkeydown={onPanelKeydown}
  in:enterReading
  out:leaveReading
>
  <Pane class="reading-pane" aria-busy={loading}>
    <div class="progress-bar" class:active={loading} aria-hidden="true"></div>

    <header class="head">
      <div class="strand-row">
        {#if tokens.length > 0}
          <TokenStrand
            {tokens}
            at={clampedIdx}
            tint={strandTint}
            onpick={(nextIdx) => openWordReading(turnIdx, nextIdx, { channel, tab: simpleUi.readingTab, step: true })}
          />
        {/if}
        <div class="close-slot">
          <IconButton icon="close" label="Close word reading" onclick={closeWordReading} />
        </div>
      </div>

      {#if token}
        <div class="gist">
          <span class="picked-word">{formatTokenDisplay(token.text)}</span>
          {#if chosenProb !== null}
            <span class="picked-meta">{formatP(chosenProb)} likely</span>
          {/if}
          {#if channel === "thinking"}
            <span class="picked-tag">thinking</span>
          {/if}
        </div>
      {/if}

      <div class="tabs-wrap">
        <Tabs
          label="Reading views"
          options={TAB_OPTIONS}
          value={simpleUi.readingTab}
          onchange={(next) => { simpleUi.readingTab = next; }}
        />
      </div>
    </header>

    <div class="body">
      {#if simpleUi.readingTab === "instead"}
        <p class="explain">
          {#if candidateData.fromFullVocab}
            {(samplingState.temperature ?? 0) === 0
              ? "Next choices before greedy cutoff. Press any word to try it instead."
              : "Next choices before top-p cutoff. Press any word to try it instead."}
          {:else if candidates.length === 1 && (chosenProb ?? 0) >= 0.85}
            The model was very sure about this word. Write any other word below to try a different direction.
          {:else}
            Other words the model considered here. Press any word to try it instead.
          {/if}
        </p>
        {#if candidates.length > 0}
          <div class="cand-list">
            {#each candidates as cand, i (cand.id ?? `${cand.text}:${i}`)}
              <button
                type="button"
                class="cand"
                class:chosen={cand.chosen}
                disabled={cand.chosen || genStatus.active || !nodeId || rawIndex === null}
                onclick={(ev) => void pickAlternative(cand, ev.currentTarget)}
              >
                <span class="cand-bar" style:width={`${Math.max(2, Math.round((cand.p / maxCandP) * 100))}%`} aria-hidden="true"></span>
                <span class="cand-text">{formatTokenDisplay(cand.text)}</span>
                <span class="cand-p">{formatP(cand.p)}</span>
              </button>
            {/each}
          </div>
        {:else}
          <p class="empty">No alternatives were saved for this word.</p>
        {/if}

        {#if nodeId && rawIndex !== null}
          <form class="custom-fork" onsubmit={submitCustomWord}>
            <input
              bind:this={customInputEl}
              type="text"
              bind:value={customWord}
              placeholder="Write another word…"
              aria-label="Replace this word with custom text"
              disabled={genStatus.active}
            />
            <button type="submit" class="try-btn" disabled={!customWord.trim() || genStatus.active}>
              Try
            </button>
          </form>
        {/if}

      {:else if simpleUi.readingTab === "layers"}
        <p class="explain">What the model was leaning toward at each layer, from input to output.</p>
        {#if loadError && layerRows.length === 0}
          <p class="empty">{loadError}</p>
        {:else if layerRows.length === 0 && !loading}
          <p class="empty">No layer lens is available for this model yet.</p>
        {:else}
          <div class="layer-col">
            {#if earlyFoldCount > 0}
              <button
                type="button"
                class="fold-early"
                aria-expanded={earlyExpanded}
                onclick={() => { earlyExpanded = !earlyExpanded; }}
              >
                <span>Layers 0 to {earlyFoldCount - 1} (early representations forming)</span>
                <span class="fold-chev" class:open={earlyExpanded} aria-hidden="true"><Icon name="right" size={14} /></span>
              </button>
            {/if}
            {#each layerRows as row, idx (row.layer)}
              {#if earlyExpanded || idx >= earlyFoldCount}
                {@const tint = depthTint(row.depth) ?? "var(--tint)"}
                {@const isOpen = expandedLayer === row.layer}
                <div class="layer-item" style:--layer-tint={tint}>
                  <button
                    type="button"
                    class="layer-row"
                    class:uncertain={row.uncertain}
                    aria-expanded={isOpen}
                    onclick={() => { expandedLayer = isOpen ? null : row.layer; }}
                  >
                    <span class="l-num">L{row.layer}</span>
                    <span class="l-bar-wrap" aria-hidden="true">
                      <span class="l-bar" style:width={`${Math.round(row.barShare * 100)}%`}></span>
                    </span>
                    <span class="l-toks">
                      {#if row.tokens.length > 0}
                        {#each row.tokens as t (t.family)}
                          <span class="l-tok" class:faint={t.faint} data-tip={t.tip}>{t.text}</span>
                        {/each}
                      {:else}
                        <span class="l-tok faint">forming</span>
                      {/if}
                    </span>
                    <span class="l-score" data-tip={row.scoreLabel.startsWith("z ") ? "Standard deviations above typical activation" : "Predicted probability"}>{row.scoreLabel}</span>
                  </button>
                  {#if isOpen && (row.attnToken || row.mlpToken)}
                    <div class="layer-detail" transition:expand={{ duration: 180 }}>
                      {#if row.attnToken}<span>Attention added <b>{row.attnToken}</b></span>{/if}
                      {#if row.mlpToken}<span>MLP added <b>{row.mlpToken}</b></span>{/if}
                    </div>
                  {/if}
                </div>
              {/if}
            {/each}
          </div>
          {#if lensProvenance}
            <p class="foot-note" data-tip="S-lens tracks how early states align with later vocabulary; R-lens translates hidden states into next-word probabilities">{lensProvenance}</p>
          {/if}
        {/if}

      {:else if simpleUi.readingTab === "neurons"}
        <div class="neurons-head">
          <p class="explain">Units that pushed for or against this word. Open any row to steer it.</p>
          <div class="kind-filters" role="group" aria-label="Filter units">
            <button type="button" class="k-pill" aria-pressed={unitFilter === "all"} onclick={() => { unitFilter = "all"; }}>All</button>
            <button type="button" class="k-pill" aria-pressed={unitFilter === "mlp"} onclick={() => { unitFilter = "mlp"; }}>MLP</button>
            {#if hasGatedMixer}
              <button type="button" class="k-pill is-ov" aria-pressed={unitFilter === "ov"} onclick={() => { unitFilter = "ov"; }}>OV attention</button>
            {/if}
            <button type="button" class="k-pill" aria-pressed={unitFilter === "head"} onclick={() => { unitFilter = "head"; }}>Heads</button>
          </div>
        </div>

        {#if loadError && neuronRows.length === 0}
          <p class="empty">{loadError}</p>
        {:else if anatomy?.units_absent && neuronRows.length === 0}
          <p class="empty">{anatomy.units_absent}</p>
        {:else if neuronRows.length === 0 && !loading}
          <p class="empty">No active unit readings were found for this word.</p>
        {:else}
          <div class="unit-list">
            {#each neuronRows as row (row.unit)}
              {@const d = layerDepth(row.layer, Math.max(1, layerCount - 1))}
              {@const tint = (row.kind === "ov" ? depthTint2(d) : depthTint(d)) ?? "var(--tint)"}
              {@const open = expandedUnit === row.unit}
              {@const steer = unitSteeringState(row.unit)}
              {@const pushable = canPush(row.kind)}
              <div class="unit-card" class:steered={steer.active} style:--unit-tint={tint}>
                <button
                  type="button"
                  class="unit-row"
                  aria-expanded={open}
                  onclick={() => { expandedUnit = open ? null : row.unit; }}
                >
                  <span class="u-bar" style:width={`${Math.max(4, Math.round(row.share * 100))}%`} class:neg={row.contribution < 0} aria-hidden="true"></span>
                  <span class="u-main">
                    <span class="u-label" class:weak={row.weak} class:lent={row.lentFrom !== null}>
                      {row.labelText ?? row.short}
                    </span>
                    <span class="u-sub">
                      {#if row.labelText}
                        <span class="u-addr">{row.short}</span>
                      {:else}
                        <span class="u-addr">{row.kind === "ov" ? "OV attention neuron" : row.kind === "head" ? "Attention head" : "MLP neuron"}</span>
                      {/if}
                      {#if row.kind === "ov"}<span class="u-kind">OV</span>{/if}
                      {#if row.lentFrom}<span class="u-lent">from {row.lentFrom.split("/").at(-1)}</span>{/if}
                      {#if steer.active}
                        <span class="u-badge">{steer.ablate ? "Silenced" : `Steered ${steer.alpha > 0 ? "+" : ""}${steer.alpha}`}</span>
                      {/if}
                    </span>
                  </span>
                  <span class="u-val">{formatContribution(row.contribution)}</span>
                </button>

                {#if open}
                  <div class="unit-controls" transition:expand={{ duration: 180 }}>
                    {#if pushable}
                      <label class="dial-row">
                        <span class="dial-ends">
                          <span>Lower</span>
                          <span>{steer.active && !steer.ablate ? `${steer.alpha > 0 ? "+" : "−"}${Math.abs(steer.alpha).toFixed(1)}` : "Neutral"}</span>
                          <span>Higher</span>
                        </span>
                        <input
                          type="range"
                          min={-UNIT_PUSH_MAX}
                          max={UNIT_PUSH_MAX}
                          step="0.5"
                          value={steer.active && !steer.ablate ? steer.alpha : 0}
                          oninput={(ev) => onNeuronSlider(row.unit, Number(ev.currentTarget.value))}
                        />
                      </label>
                    {/if}
                    <div class="unit-actions">
                      <button
                        type="button"
                        class="u-act"
                        aria-pressed={steer.active && steer.ablate}
                        onclick={() => toggleSilenceUnit(row.unit)}
                      >
                        {steer.active && steer.ablate ? "Silenced" : "Silence"}
                      </button>
                      {#if steer.active}
                        <button type="button" class="u-act primary" disabled={genStatus.active} onclick={tryOnReply}>
                          Try on this reply
                        </button>
                        <button type="button" class="u-act" onclick={() => setUnitTerm(row.unit, null)}>
                          Reset
                        </button>
                      {/if}
                      {#if row.labelUrl}
                        <a class="u-link" href={row.labelUrl} target="_blank" rel="noopener noreferrer">
                          Neuron Lens
                        </a>
                      {/if}
                    </div>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
          {#if unitLabels.credit}
            <p class="foot-note">{unitLabels.credit}</p>
          {/if}
        {/if}

      {:else if simpleUi.readingTab === "attention"}
        <p class="explain">Which earlier words the model looked back at to choose this word.</p>
        <AttentionView
          patterns={anatomy?.patterns ?? null}
          context={anatomy?.context ?? null}
          activeWord={token?.text ?? ""}
          {layerCount}
          {gatedChannels}
          {hasDeltaNet}
          {loading}
          onpickunit={jumpToOvNeuron}
        />
      {/if}
    </div>
  </Pane>
</div>

<style>
  .reading-wrap {
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-height: 100%;
  }
  .reading-wrap.is-sheet {
    height: 100%;
  }
  .reading-wrap :global(.reading-pane) {
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    max-height: 100%;
    overflow: hidden;
    --r: var(--r-pane);
    --pad: var(--s4);
    padding: var(--s4);
  }
  .reading-wrap:not(.is-sheet) :global(.reading-pane) {
    min-height: min(340px, 56dvh);
  }
  .reading-wrap.is-sheet :global(.reading-pane) {
    height: 100%;
    border-radius: var(--r-pane) var(--r-pane) var(--r-row) var(--r-row);
  }

  .progress-bar {
    position: absolute;
    left: var(--s5);
    right: var(--s5);
    top: 0;
    height: 2px;
    border-radius: 2px;
    background: linear-gradient(90deg, var(--deep), var(--late));
    opacity: 0;
    transform-origin: left;
    transform: scaleX(0.08);
    transition: opacity var(--fast) var(--ease), transform var(--shift) var(--ease-soft);
    pointer-events: none;
  }
  .progress-bar.active {
    opacity: 0.78;
    transform: scaleX(0.84);
  }
  .reading-wrap:focus { outline: none; }

  .head {
    flex: none;
    display: grid;
    gap: var(--s2);
    padding-bottom: var(--s3);
  }
  .strand-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--s2);
  }
  .close-slot { display: flex; align-items: center; }

  .gist {
    display: flex;
    align-items: baseline;
    justify-content: center;
    gap: var(--s3);
    min-height: 24px;
  }
  .picked-word {
    font: var(--type-label);
    color: var(--ink);
  }
  .picked-meta {
    font: var(--type-meta);
    color: var(--ink3);
    font-variant-numeric: tabular-nums;
  }
  .picked-tag {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink3);
    font: var(--type-meta);
  }
  .tabs-wrap {
    display: flex;
    justify-content: center;
  }

  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: grid;
    align-content: start;
    gap: var(--s3);
    padding-right: 2px;
    scrollbar-width: thin;
  }
  .explain {
    margin: 0;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .empty {
    margin: 0;
    padding: var(--s4);
    border-radius: var(--r-in);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-small);
  }
  .foot-note {
    margin: var(--s1) 0 0;
    color: var(--ink3);
    font: var(--type-meta);
    text-align: center;
  }

  /* ---- Instead ---- */
  .cand-list { display: grid; gap: 4px; }
  .cand {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    min-height: 38px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-col);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-small);
    text-align: left;
    overflow: hidden;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .cand:hover:not(:disabled) { background: var(--wash2); }
  .cand:active:not(:disabled) { scale: 0.99; }
  .cand:disabled { cursor: default; }
  .cand.chosen { font-weight: 600; }
  .cand-bar {
    position: absolute;
    inset: 0 auto 0 0;
    background: color-mix(in oklch, var(--late) 16%, transparent);
    border-radius: var(--r-col);
    pointer-events: none;
    transition: width var(--glide) var(--ease);
  }
  .cand.chosen .cand-bar {
    background: color-mix(in oklch, var(--late) 26%, transparent);
  }
  .cand-text, .cand-p { position: relative; z-index: 1; }
  .cand-text { overflow: hidden; text-overflow: ellipsis; white-space: pre; }
  .cand-p { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; flex: none; }

  .custom-fork {
    display: flex;
    gap: var(--s2);
    margin-top: var(--s2);
  }
  .custom-fork input {
    flex: 1 1 0;
    min-width: 0;
    height: 36px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-small);
  }
  .custom-fork input::placeholder { color: var(--ink3); }
  .try-btn {
    height: 36px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--ink);
    color: var(--paper);
    font: var(--type-control);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease);
  }
  .try-btn:disabled { opacity: 0.35; cursor: default; }

  /* ---- Layers ---- */
  .layer-col { display: grid; gap: 3px; }
  .fold-early {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    height: 34px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-col);
    background: var(--wash);
    color: var(--ink3);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .fold-early:hover { background: var(--wash2); color: var(--ink); }
  .fold-chev {
    display: inline-grid;
    place-items: center;
    transition: transform var(--fast) var(--ease);
  }
  .fold-chev.open { transform: rotate(90deg); }
  .layer-item { display: grid; gap: 2px; }
  .layer-row {
    display: grid;
    grid-template-columns: 36px 58px minmax(0, 1fr) 48px;
    align-items: center;
    gap: var(--s2);
    min-height: 30px;
    padding: 2px var(--s2);
    border: 0;
    border-radius: var(--r-col);
    background: transparent;
    color: var(--ink);
    font: var(--type-small);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease);
  }
  .layer-row:hover { background: var(--wash); }
  .layer-row.uncertain { opacity: 0.65; }
  .l-num { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .l-bar-wrap {
    height: 6px;
    border-radius: 3px;
    background: var(--wash);
    overflow: hidden;
  }
  .l-bar {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--layer-tint, var(--tint));
    transition: width var(--glide) var(--ease);
  }
  .l-toks {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
  }
  .l-tok {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre;
    color: var(--ink);
  }
  .l-tok.faint { color: var(--ink3); font: var(--type-meta); }
  .l-score { text-align: right; color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .layer-detail {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1) var(--s4);
    padding: 4px var(--s3) 6px 44px;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .layer-detail b { color: var(--ink); font-weight: 500; }

  /* ---- Neurons ---- */
  .neurons-head { display: grid; gap: var(--s2); }
  .kind-filters { display: flex; flex-wrap: wrap; gap: var(--s1); }
  .k-pill {
    height: 28px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .k-pill:hover { background: var(--wash2); color: var(--ink); }
  .k-pill[aria-pressed="true"] {
    background: color-mix(in oklch, var(--tint) 18%, var(--wash));
    color: var(--ink);
  }
  .k-pill.is-ov[aria-pressed="true"] {
    background: color-mix(in oklch, var(--late2) 24%, var(--wash));
  }

  .unit-list { display: grid; gap: 6px; }
  .unit-card {
    border-radius: var(--r-box);
    background: var(--wash);
    overflow: hidden;
    transition: background-color var(--fast) var(--ease);
  }
  .unit-card.steered {
    background: color-mix(in oklch, var(--unit-tint, var(--tint)) 11%, var(--wash));
  }
  .unit-row {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s3);
    width: 100%;
    padding: var(--s2) var(--s3);
    border: 0;
    background: transparent;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
  }
  .u-bar {
    position: absolute;
    inset: 0 auto 0 0;
    background: color-mix(in oklch, var(--unit-tint, var(--tint)) 15%, transparent);
    pointer-events: none;
  }
  .u-bar.neg {
    background: color-mix(in oklch, var(--ink) 7%, transparent);
  }
  .u-main {
    position: relative;
    z-index: 1;
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .u-label {
    font: var(--type-small);
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .u-label.weak { color: var(--ink2); }
  .u-label.lent { font-style: italic; }
  .u-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font: var(--type-meta);
    color: var(--ink3);
  }
  .u-addr { font-variant-numeric: tabular-nums; }
  .u-kind {
    padding: 0 5px;
    border-radius: var(--r-chip);
    background: color-mix(in oklch, var(--late2) 22%, transparent);
    color: var(--ink2);
  }
  .u-lent { font-style: italic; }
  .u-badge {
    padding: 0 6px;
    border-radius: var(--r-pill);
    background: var(--ink);
    color: var(--paper);
  }
  .u-val {
    position: relative;
    z-index: 1;
    flex: none;
    font: var(--type-meta);
    color: var(--ink2);
    font-variant-numeric: tabular-nums;
  }

  .unit-controls {
    display: grid;
    gap: var(--s2);
    padding: var(--s2) var(--s3) var(--s3);
  }
  .dial-row { display: grid; gap: 4px; }
  .dial-ends {
    display: flex;
    justify-content: space-between;
    font: var(--type-meta);
    color: var(--ink3);
    font-variant-numeric: tabular-nums;
  }
  .dial-row input[type="range"] {
    width: 100%;
    accent-color: var(--unit-tint, var(--tint));
    cursor: pointer;
  }
  .unit-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s2);
  }
  .u-act {
    height: 30px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--paper);
    color: var(--ink);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), opacity var(--fast) var(--ease);
  }
  .u-act:hover:not(:disabled) { background: var(--wash2); }
  .u-act[aria-pressed="true"], .u-act.primary {
    background: var(--ink);
    color: var(--paper);
  }
  .u-act:disabled { opacity: 0.4; cursor: default; }
  .u-link {
    margin-left: auto;
    color: var(--ink3);
    font: var(--type-meta);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .u-link:hover { color: var(--ink); }
  @media (prefers-reduced-motion: reduce) {
    .cand:active { scale: none; }
    .progress-bar { transition: opacity var(--fast) var(--ease); transform: scaleX(1); }
  }
</style>
