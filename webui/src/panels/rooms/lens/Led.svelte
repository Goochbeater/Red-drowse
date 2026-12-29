<script lang="ts">
  // What led to the chosen box: its logit over an average token's, taken apart exactly, and the units that gave the most
  // of it over every way that was followed, with where they fired and what attention read.
  import { Icon, IconButton, Segmented, Token, expand } from "@stdlogits/logprob";
  import type { Circuit, CircuitNode } from "../../../lib/circuit";
  import { depthTint, depthTint2 } from "../../../lib/charts/depth";
  import { unitKey } from "../../../lib/lensTraces";
  import { factWords } from "../../../lib/simple/looks";
  import { goto } from "../../../lib/stores/rooms.svelte";
  import { lensGrid as grid, lensView as view } from "../../../lib/stores/lensGrid.svelte";
  import { select } from "../../../lib/stores/selection.svelte";
  import UnitMark from "../../../lib/ui/UnitMark.svelte";
  import { unitShort } from "../../../drawers/token/anatomy";
  import { UnitLabels } from "../../../drawers/token/labels.svelte";
  import { formatP } from "../../../drawers/token/layers";

  let { trace, error, stale, token, over = $bindable(), picked = $bindable(), onplace, onagain }: {
    trace: Circuit | null; error: string | null;
    /** It is of the box before this one, until this one has been followed. */
    stale: boolean;
    /** The box's word. */
    token: string;
    /** The unit that is pointed at, here or on the grid, and the one that is opened. */
    over: string | null; picked: string | null;
    onplace: (at: { layer: number; position: number }) => void; onagain: () => void;
  } = $props();

  const labels = new UnitLabels();
  const FEW = 10;
  let all = $state(false);
  const nodes = $derived([...(trace?.nodes ?? [])].sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow))), chosen = $derived(picked === null ? -1 : nodes.findIndex((node) => unitKey(node) === picked)), shown = $derived(all || chosen >= FEW ? nodes : nodes.slice(0, FEW)), peak = $derived(Math.max(1e-6, ...nodes.map(({ flow }) => Math.abs(flow))));
  $effect(() => { if (nodes.length) labels.want(nodes.filter(({ fitted }) => !fitted)); });
  const parts = $derived.by(() => {
    if (!trace) return [];
    const { word, neurons, attention, start, steering, rest } = trace.parts;
    return [
      { name: "Token read here", value: word, tip: "Its embedding, carried up to this layer" }, { name: "Neurons", value: neurons, tip: "Every MLP neuron at this position, up to this layer" }, { name: "Attention", value: attention, tip: "What was brought from earlier tokens" },
      { name: "First token", value: start, tip: "Looks at the very first token, where a head with nothing to look for looks" },
      ...(trace.steering !== null || Math.abs(steering) >= 0.005 ? [{ name: "Steering", value: steering, tip: trace.steering ?? "" }] : []), ...(Math.abs(rest) >= 0.05 ? [{ name: "Left over", value: rest, tip: "Rounding" }] : []),
    ];
  });
  const most = $derived(Math.max(1e-6, ...parts.map(({ value }) => Math.abs(value))));
  const tint = (node: { layer: number; fitted: boolean }): string => (node.fitted ? depthTint2 : depthTint)(node.layer / Math.max(1, (trace?.layers ?? 2) - 1)) ?? "var(--tint)";
  const at = (position: number): string => { const own = grid.at(position); return own ? own.run.grid.columns[own.column].token : ""; };
  function says(node: CircuitNode): string {
    const label = node.fitted ? null : labels.label(node.unit, node.kind, node.pole);
    return label?.text ?? (node.facts ? factWords(node.kind, node.facts)?.join(", ") : null) ?? "";
  }
  /** To a tenth of a logit, so that the parts can be added up. */
  const logits = (value: number): string => { const size = Math.abs(value), text = size.toFixed(size >= 0.095 ? 1 : 2); return Number(text) === 0 ? "0" : `${value < 0 ? "−" : "+"}${text}`; };
  const open = (unit: string): void => { select({ kind: "unit", id: unit }); goto("units"); };
  const STEPS = [1, 2, 3, 4].map((value) => ({ value: String(value), label: String(value) }));
</script>

<section class="led" aria-label="What led to it" aria-busy={stale || (!trace && !error)}>
  <h3>What led to <Token {token} />{#if trace && !stale}<span class="meta">{logits(trace.box.above)} logits over an average token</span>{/if}</h3>
  {#if trace}
    <div class:stale>
      <dl>
        {#each parts as { name, value, tip } (name)}<div data-tip={tip}><dt>{name}</dt><dd class="bar" class:neg={value < 0} aria-hidden="true"><i style:width="{(Math.abs(value) / most) * 50}%"></i></dd><dd>{logits(value)}</dd></div>{/each}
      </dl>
      <ul>
        {#each shown as node (unitKey(node))}
          {@const key = unitKey(node)}{@const text = says(node)}
          <li style:--own={tint(node)}>
            <button type="button" class="unit" class:over={over === key} class:neg={node.flow < 0} aria-expanded={picked === key} onpointerenter={(event) => { if (event.pointerType !== "touch") over = key; }} onpointerleave={() => (over = null)} onclick={() => (picked = picked === key ? null : key)}>
              <span class="mark"><UnitMark kind={node.kind} tint={tint(node)} fitted={node.fitted} unit={node.unit} size={11} /></span>
              <span class="uid">{unitShort(node.unit)}{#if node.pole}<small>{node.pole === "+" ? "+" : "−"}</small>{/if}</span><span class="on"><Token token={at(node.position)} /></span><em>{logits(node.flow)}</em>
              <span class="says">{text}</span><span class="share" aria-hidden="true"><i style:width="{Math.max(3, (Math.abs(node.flow) / peak) * 100)}%"></i></span>
            </button>
            {#if picked === key}
              <div class="more" transition:expand>
                <p class="meta">Fired at {node.value.toFixed(2)}{node.over === null ? "" : node.over >= 1 ? `, ${node.over.toFixed(1)} times its strongest on ordinary text` : `, ${Math.round(100 * node.over)}% of its strongest on ordinary text`}. {Math.abs(node.flow - node.direct) < 0.005 ? "All of it went straight to the box." : `${logits(node.direct)} went straight to the box, ${logits(node.flow - node.direct)} through other units.`}</p>
                {#each [...node.looks].sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow)).slice(0, 4) as { position, head, weight, flow, asked, found } (`${position}.${head}`)}
                  <button type="button" class="look" onclick={() => onplace({ layer: Math.max(0, node.layer - 1), position })}><Token token={at(position)} /><span class="meta">at {position + 1} · head {head} · weight {formatP(weight)}</span><em>{logits(flow)}</em></button>
                  {#if asked.length + found.length}<div class="match">{#each [...asked.slice(0, 2), ...found.slice(0, 2)] as part (part.unit)}<button type="button" data-tip={part.kind === "q" ? "What it looked for" : "What it was found by"} onclick={() => open(part.unit)}><UnitMark kind={part.kind} tint={tint(part)} fitted={part.fitted} unit={part.unit} size={10} />{unitShort(part.unit)}</button>{/each}</div>{/if}
                {/each}
                <div class="acts"><button type="button" class="dw-quiet" onclick={() => onplace({ layer: node.layer, position: node.position })}>Its place</button><button type="button" class="dw-quiet" onclick={() => open(node.unit)}>Open unit<Icon name="right" /></button></div>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
      <div class="foot">
        {#if nodes.length > FEW}<button type="button" class="dw-text" onclick={() => (all = !all)}>{all ? `The strongest ${FEW}` : `All ${nodes.length}`}</button>{/if}
        <span class="steps"><span class="meta" id="led-steps">Steps back</span><Segmented label="Steps back" value={String(view.steps)} onchange={(v) => (view.steps = Number(v))} options={STEPS} /></span>
      </div>
      <p class="meta">{trace.seen} units weighed{trace.read < trace.layers ? `, attention at ${trace.read} of ${trace.layers} layers` : ""}{trace.splits ? "" : ". What a unit read can't be taken apart in this model"}{labels.credit ? `. ${labels.credit}` : ""}</p>
    </div>
  {:else if error}
    <p class="meta fault">{error}<button type="button" class="dw-text" onclick={onagain}>Try again</button></p>
  {:else}
    <div class="ghost" aria-hidden="true">{#each [0, 1, 2, 3, 4, 5] as i (i)}<i></i>{/each}</div>
  {/if}
</section>

<style>
  .led { display: grid; gap: 10px; min-width: 0; }
  .led > div { display: grid; gap: 10px; min-width: 0; transition: opacity var(--fast) var(--ease); }
  .led > .stale { opacity: var(--dim); }
  h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 0; color: var(--ink2); font: var(--type-control); }
  .meta { margin: 0; color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  h3 .meta { flex: 1 0 100%; }
  dl { display: grid; gap: 1px; margin: 0; }
  dl > div { display: grid; grid-template-columns: 112px minmax(0, 1fr) 44px; align-items: center; gap: 10px; min-height: 24px; }
  dt { color: var(--ink2); font: var(--type-meta); }
  dd { margin: 0; color: var(--ink); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; }
  /* What raised it goes to the right of the middle, what held it down to the left. */
  .bar { position: relative; height: 4px; }
  .bar::before { content: ""; position: absolute; left: 50%; top: -5px; bottom: -5px; width: 1px; background: var(--wash2); }
  .bar i { position: absolute; left: 50%; top: 0; bottom: 0; border-radius: 0 2px 2px 0; background: var(--tint); transition: width var(--glide) var(--ease); }
  .bar.neg i { right: 50%; left: auto; border-radius: 2px 0 0 2px; background: var(--ink3); }
  ul { display: grid; gap: 1px; margin: 0 -10px; padding: 0; list-style: none; }
  li { min-width: 0; }
  .unit { display: grid; grid-template-columns: 16px auto minmax(0, 1fr) 44px; align-items: center; gap: 0 8px; width: 100%; min-height: 46px; padding: 5px 10px; border: 0; border-radius: 10px; background: transparent; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .unit.over, .unit[aria-expanded="true"] { background: color-mix(in oklab, var(--own) 12%, transparent); }
  .mark { display: grid; justify-self: center; }
  .uid { font: 600 14px/20px var(--display); letter-spacing: -0.01em; white-space: nowrap; }
  .uid small { margin-left: 1px; color: var(--ink3); font: inherit; }
  .on { min-width: 0; overflow: hidden; white-space: nowrap; }
  em { color: var(--ink); font: 600 13px/18px var(--text); font-style: normal; font-variant-numeric: tabular-nums; text-align: right; }
  .neg em { color: var(--ink3); }
  .says { grid-column: 2 / span 2; overflow: hidden; min-height: 18px; color: var(--ink2); font: var(--type-meta); white-space: nowrap; text-overflow: ellipsis; }
  .unit[aria-expanded="true"] .says { white-space: normal; }
  .share { height: 4px; border-radius: 2px; background: var(--wash2); overflow: hidden; }
  .share i { display: block; height: 100%; margin-left: auto; border-radius: 2px; background: var(--own); }
  .neg .share i { background: var(--ink3); }
  .more { display: grid; gap: 8px; padding: 6px 10px 12px 34px; }
  .look { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; cursor: pointer; }
  .look em { margin-left: auto; }
  .match { display: flex; flex-wrap: wrap; gap: 0 4px; margin: -4px 0 0 -6px; }
  .match button { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px 0 6px; border: 0; border-radius: var(--r-pill); background: none; color: var(--ink2); font: var(--type-meta); font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .match button:hover { background: var(--wash); color: var(--ink); }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; }
  .steps { display: inline-flex; align-items: center; gap: 10px; margin-left: auto; }
  .fault { display: flex; gap: 12px; }
  .ghost { gap: 4px; }
  .ghost i { height: 28px; border-radius: 10px; background: var(--wash); }
  @media (max-width: 720px), (pointer: coarse) { .look { min-height: 44px; } .match button { height: 40px; } }
</style>
