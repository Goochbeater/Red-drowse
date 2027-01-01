<script lang="ts">
  // Every model there is: how it is built, drawn small; what it is good for; what it takes; and the one thing to do with
  // it. A row opens for the rest of what there is to know, and to choose what comes with it.
  import { APP_NAME } from "../../lib/appName";
  import { Icon, Expander, expand } from "@stdlogits/logprob";
  import { cameBefore, view, sizeOf, type Door } from "./door.svelte";
  import { modelsForChooser } from "./modelSelection";
  import { makerOf, MOST, shapeOf } from "./modelShapes";
  import { formatBytes } from "../../lib/format/bytes";
  import type { HostedModelOption } from "../../lib/shell";
  import LightBar from "../../lib/ui/LightBar.svelte";

  let { door, under = 3, seen = $bindable(null), onget, onopen }: { door: Door; /** The row of what is on its way is on the screen; null while there is none, or nobody has looked. */ seen?: boolean | null; /** Which heading the base models have, under the one of the list. */ under?: 2 | 3; /** Someone wants this one fetched. */ onget: (id: string, /** What was pressed. */ pressed: HTMLElement) => void; onopen: (id: string, fresh: boolean) => void } = $props();
  let opened = $state<string | null>(null);
  /** What is here comes first. */
  const sorted = (models: HostedModelOption[]) => modelsForChooser(models).toSorted((a, b) => Number(b.setupComplete) - Number(a.setupComplete));
  const phone = $derived(sorted(door.models.filter(({ onPhone }) => onPhone)));
  const chat = $derived(sorted(door.models.filter(({ modelType, onPhone }) => modelType !== "base" && !onPhone))), base = $derived(sorted(door.models.filter(({ modelType }) => modelType === "base")));
  /** The browser can't hold some of its models here: the phone's files are the way to run those. */
  const tooBig = $derived(chat.some(({ fit }) => fit === "blocked"));
  let token = $state("");
  /** The row that waits for a Hugging Face token. */
  let tokenFor = $state<string | null>(null);
  function fetch(model: HostedModelOption, pressed: HTMLElement): void {
    if (model.onPhone?.gated && !token.trim()) { tokenFor = model.id; return; }
    door.token = model.onPhone?.gated ? token.trim() : undefined;
    tokenFor = null;
    onget(model.id, pressed);
  }
  const technical = $derived(view.mode === "technical");
  const down = $derived(door.snapshot.download), coming = (id: string) => down.modelVariantId === id && ["requesting_persistence", "downloading", "cancelling"].includes(down.phase);
  const share = $derived(down.progress && down.progress.bytesTotal > 0 ? down.progress.bytesReceived / down.progress.bytesTotal : 0), percent = $derived(Math.floor(100 * share));
  const watch = (row: Element) => { const eyes = new IntersectionObserver(([one]) => { seen = one.isIntersecting; }, { rootMargin: "-72px 0px -24px 0px", threshold: 0.7 }); eyes.observe(row); return () => { eyes.disconnect(); seen = null; }; };

  /** What to expect of it, in a line. */
  const about = (model: HostedModelOption): string => model.onPhone ? model.onPhone.about ?? (model.onPhone.found ? `Found in ${model.onPhone.found}` : "A file of yours, run by the phone") : model.modelType === "base" ? makerOf(model.modelId) ?? "Goes on from what you write" : model.fit === "recommended" ? "Suits this device" : model.tier === "fastest" ? "The smallest. Quick but often wrong" : model.tier === "quality" ? "The best answers. Takes the most memory" : "Good answers for its size";
  /** How fast it has been on this device. (It stands with what it is good for, or on a phone with how large it is.) */
  const pace = (model: HostedModelOption): string => model.measuredTokensPerSecond ? ` · ${Math.round(model.measuredTokensPerSecond * 0.75)} words a second` : "";
  const tools = $derived<Record<HostedModelOption["firstRunPacks"][number]["kind"], [name: string, tells: string]>>(technical ? {
    jlens: ["R lens", "What each layer would have said"], slens: ["S lens", "What the early layers have read"], units: ["Units", "Search, read, push and silence them"], attention: ["Attention bases", "Query, key and output neurons for every head"], sae: ["SAE", "Learned features to read and steer by"],
  } : {
    jlens: ["Layers", "What each layer would have said"], slens: ["Early layers", "What the first layers have read"], units: ["Neurons", "Find and read them. Turn them up or off"], attention: ["Attention neurons", "What a word looks for and what it finds"], sae: ["Features", "Learned features to read and steer by"],
  });
  const phoneFacts = (model: HostedModelOption): [string, string][] => [["Runs on", "The phone"], ["Reads at most", `${model.contextTokens.toLocaleString("en-US")} tokens`], ["File", model.size], ...(model.onPhone?.found ? [["Found in", model.onPhone.found] as [string, string]] : []), ["Speed here", model.measuredTokensPerSecond ? `${Math.round(model.measuredTokensPerSecond)} tokens a second` : "Measured when it first loads"]];
  /** What comes with it and is told by itself. (Lenses and neurons are one download: its neurons.) */
  const others = (model: HostedModelOption) => model.reading ? model.firstRunPacks.filter(({ kind }) => kind === "sae") : model.firstRunPacks;
  const facts = (model: HostedModelOption): [string, string][] => { const { layers, each } = shapeOf(model.modelId); return [["Layers", `${layers}`], ["Neurons", (layers * each).toLocaleString("en-US")], ["Reads at most", `${model.contextTokens.toLocaleString("en-US")} tokens`], ["Languages", model.language], ["Speed here", model.measuredTokensPerSecond ? `${Math.round(model.measuredTokensPerSecond)} tokens a second` : "Measured at its first reply"], ["Precision", /f16/.test(model.id) ? "16-bit" : "4-bit"]]; };
</script>

<!-- (While its files come, its layers light up one after the other, as far as they are.) -->
{#snippet glyph(model: HostedModelOption, lit: number | null, going: boolean)}
  {@const { layers, each } = shapeOf(model.modelId)}{@const high = 30 * Math.sqrt(each / MOST)}
  <svg class="glyph" viewBox="0 0 112 32" width="112" height="32" aria-hidden="true" class:here={model.setupComplete}>{#each { length: layers } as _, i (i)}<rect class:lit={lit !== null && i < Math.floor(lit * layers)} class:next={going && i === Math.floor((lit ?? 0) * layers)} x={1 + i * 3} y={16 - high / 2} width="2" height={high} rx="1" style:--i={i / (layers - 1)} />{/each}</svg>
{/snippet}

{#snippet row(model: HostedModelOption)}
  {@const own = coming(model.id)}{@const short = door.short(model)}{@const wide = opened === model.id}{@const asked = door.asking?.id === model.id ? door.asking.what : null}
  <li data-model={model.id} data-catch={wide || (door.chosen === model.id && !model.setupComplete) ? "" : undefined} class:open={wide} class:chosen={door.chosen === model.id && !model.setupComplete} {@attach down.modelVariantId === model.id && !model.setupComplete && watch}>
    <div class="line">
      <button type="button" class="what" aria-expanded={wide} aria-label="{model.name}: {wide ? 'less' : 'more'} about it" onclick={() => { opened = wide ? null : model.id; }}>
        {#if model.onPhone}<span class="chip" class:here={model.setupComplete} aria-hidden="true"><svg viewBox="0 0 16 24" width="16" height="24"><rect x="1.5" y="1.5" width="13" height="21" rx="3" fill="none" stroke="currentColor" stroke-width="1.6" /><path d="M6 19h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /></svg><i>LiteRT</i></span>{:else}{@render glyph(model, own ? share : model.setupComplete ? null : cameBefore(model) || null, own)}{/if}
        <span class="name">{model.name}</span>
        <span class="about">{about(model)}{#if pace(model)}<span class="pace">{pace(model)} here</span>{/if}</span>
      </button>
      <span class="size">{model.setupComplete ? sizeOf(model) : short > 0 ? `Needs ${formatBytes(short)} more room` : own ? `${percent}% of ${sizeOf(model)}` : model.partialBytes || model.installed ? `${formatBytes(Math.max(0, model.remainingDownloadBytes - (model.partialBytes ?? 0)))} to go` : sizeOf(model)}<span class="pace">{pace(model)}</span></span>
      <span class="does">
        {#if model.setupComplete}<button type="button" class="dw-button" disabled={door.loading} onclick={() => onopen(model.id, false)}>Open</button>
        {:else if own}<button type="button" class="dw-quiet" disabled={down.phase !== "downloading"} onclick={() => door.pause()}>{model.onPhone ? "Stop" : "Pause"}</button>
        {:else if model.fit === "blocked" || model.catalogAvailable === false}<span class="not">Incompatible with device</span>
        {:else}<button type="button" class="dw-quiet get" disabled={door.loading || short > 0 || !down.available} onclick={(event) => fetch(model, event.currentTarget)}>{(model.partialBytes || model.installed) && !model.onPhone ? "Go on" : "Download"}</button>{/if}
      </span>
      <button type="button" class="turn" tabindex="-1" aria-hidden="true" onclick={() => { opened = wide ? null : model.id; }}><Icon name="down" size={18} /></button>
    </div>
    {#if tokenFor === model.id && model.onPhone}
      <div class="gate" transition:expand={{ duration: 260 }}>
        <p>Google asks you to accept this model's license first. <a href="https://huggingface.co/{model.onPhone.repo}" target="_blank" rel="noreferrer">1. Accept it on Hugging Face</a>, then <a href="https://huggingface.co/settings/tokens" target="_blank" rel="noreferrer">2. make a read token</a> and paste it here. It goes only to huggingface.co and isn't saved.</p>
        <div class="paste"><input type="password" bind:value={token} autocomplete="off" spellcheck="false" placeholder="hf_…" aria-label="Hugging Face read token" /><button type="button" class="dw-button" disabled={door.loading || !token.trim()} onclick={(event) => fetch(model, event.currentTarget)}>Download</button></div>
      </div>
    {/if}
    {#if !wide && !model.onPhone && model.fit === "blocked" && model.reason}<p class="why">{model.reason}</p>{/if}
    {#if own}<div class="bar" transition:expand={{ duration: 260 }}><LightBar {share} label="How much of {model.name} has come" says={`${percent}% of ${sizeOf(model)}`} high={20} /></div>{/if}
    {#if wide}
      <div class="more" transition:expand={{ duration: 260 }}><div class="in">
        {#if model.fit === "uncertain" || model.fit === "blocked"}<p class="warn">{model.reason}</p>{/if}
        {#if model.modelType === "base"}<p>A base model predicts the next words of a text. It isn't trained to chat or answer questions, and it can write offensive things.</p>{/if}
        {#if model.onPhone}<p>The phone runs this itself with LiteRT-LM, on its GPU or CPU, whichever is faster. You get the chat, the loom, saved chats and the red-team tools, and each word is coloured by how likely it was. Its layers and neurons can't be read, so there is nothing to steer.</p>{/if}
        <dl>{#each model.onPhone ? phoneFacts(model) : facts(model) as [what, value] (what)}<div><dt>{what}</dt><dd>{value}</dd></div>{/each}</dl>
        {#if model.reading || others(model).length}
          <div class="tools">
            {#if model.reading}<div class="tool"><span><b>{technical ? "Lenses and units" : "Its neurons"}</b><small>{technical ? "R lens, S lens, neurons and attention" : "They show what pushed for each word. You can turn them up or off"}</small></span><span class="much">{model.reading.held >= model.reading.total * 0.999 ? "Here" : formatBytes(model.reading.total - model.reading.held)}</span>{#if model.reading.held >= model.reading.total * 0.999}<span class="with"><Icon name="check" size={16} /></span>{:else}<button type="button" class="switch" role="switch" aria-checked={model.reading.wanted} aria-label="Download its neurons with it" disabled={door.loading} onclick={() => door.controller.setReadingWanted(model.id, !model.reading!.wanted)}></button>{/if}</div>{/if}
            {#each others(model) as pack (pack.id)}
              <div class="tool"><span><b>{tools[pack.kind][0]}</b><small>{model.firstRunPacks.find(({ kind }) => kind === pack.kind) === pack ? tools[pack.kind][1] : pack.name}</small></span><span class="much">{pack.installed ? "Here" : formatBytes(pack.bytes)}</span>{#if pack.requiredForSetup || pack.installed}<span class="with"><Icon name="check" size={16} /></span>{:else}<button type="button" class="switch" role="switch" aria-checked={pack.selected} aria-label="Download {technical ? tools[pack.kind][0] : tools[pack.kind][0].toLowerCase()} with it" disabled={door.loading} onclick={() => door.pack(model.id, pack.id, !pack.selected)}></button>{/if}</div>
            {/each}
          </div>
        {/if}
        {#if model.setupIssue}<p class="warn">{model.setupIssue}</p>{:else if model.toolNotice}<p>{model.toolNotice}</p>{/if}
        {#if model.license?.notice}<p class="fine">{model.license.notice}</p>{/if}
        <div class="foot">
          {#if asked === "remove"}<span>{model.onPhone?.found ? `Take ${model.name} off the list? The file stays in ${model.onPhone.found}.` : `Remove ${model.name} from this ${model.onPhone ? "phone" : "device"}? Its chats are kept.`}</span><button type="button" class="dw-button" disabled={door.loading} onclick={() => void door.remove(model.id)}>Remove</button><button type="button" class="dw-quiet" onclick={() => { door.asking = null; }}>Keep it</button>
          {:else if asked === "discard"}<span>Throw away the {formatBytes(model.partialBytes ?? 0)} that have come?</span><button type="button" class="dw-button" disabled={door.loading} onclick={() => void door.discard(model.id)}>Throw away</button><button type="button" class="dw-quiet" onclick={() => { door.asking = null; }}>Keep them</button>
          {:else}
            {#if model.setupComplete}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => onopen(model.id, true)}>{model.modelType === "base" ? "New text" : "New chat"}</button><button type="button" class="dw-quiet" disabled={door.loading} onclick={() => { door.asking = { what: "remove", id: model.id }; }}>Remove it</button>
            {:else if model.partialBytes && !own && door.controller.discardPartialDownload}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => { door.asking = { what: "discard", id: model.id }; }}>Throw away what has come</button>{/if}
            <div class="links"><a href={model.sourceUrl} target="_blank" rel="noreferrer">Source</a>{#if model.license}<a href={model.license.url} target="_blank" rel="noreferrer">{model.license.name} license</a>{/if}</div>
          {/if}
        </div>
      </div></div>
    {/if}
  </li>
{/snippet}

{#if phone.length}
  <svelte:element this={`h${under}`} class="kind first">On the phone<span>LiteRT-LM, as Google's AI Edge Gallery runs models.{tooBig ? " Use these where a model is too big for the browser." : ""}</span></svelte:element>
  <ul class="models" aria-label="Phone models">{#each phone as model (model.id)}{@render row(model)}{/each}</ul>
  <div class="more">
    {#if door.controller.searchPhoneModels}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void door.search()}>Find models on this phone</button>{/if}
    {#if door.controller.importPhoneModel}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void door.import()}>Import a .litertlm file</button>{/if}
  </div>
  {#if door.searched}<p class="hint" role="status">{door.searched}</p>{/if}
  {#if door.controller.searchPhoneModels}<p class="hint">Downloads and your other folders are searched. AI Edge Gallery keeps its own copies private to itself, so no other app can see those.</p>{/if}
  <svelte:element this={`h${under}`} class="kind">In the browser<span>{APP_NAME}'s own engine. These open up: lenses, neurons and steering.</span></svelte:element>
{/if}
<ul class="models" aria-label="Chat models">{#each chat as model (model.id)}{@render row(model)}{/each}</ul>
{#if base.length}<svelte:element this={`h${under}`} class="kind">Base models<span>They continue a text and aren't trained to chat.</span></svelte:element><ul class="models" aria-label="Base models">{#each base as model (model.id)}{@render row(model)}{/each}</ul>{/if}
{#if technical && door.models.length > 1}
  <div class="compare"><Expander label="Compare them in a table">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="scroll" role="region" aria-label="Models compared" tabindex="0"><table>
      <thead><tr><th scope="col">Model</th><th scope="col">Download</th>{#each facts([...chat, ...base][0] ?? door.models[0]) as [what] (what)}<th scope="col">{what}</th>{/each}<th scope="col">Comes with</th><th scope="col">License</th></tr></thead>
      <tbody>{#each [...chat, ...base].filter(({ onPhone }) => !onPhone) as model (model.id)}<tr><th scope="row">{model.name}</th><td>{model.setupComplete ? "On this device" : sizeOf(model)}</td>{#each facts(model) as [what, value] (what)}<td>{value}</td>{/each}<td>{[...new Set(model.firstRunPacks.map(({ kind }) => tools[kind][0]))].join(", ") || "Steering, probes"}</td><td>{model.license?.name ?? ""}</td></tr>{/each}</tbody>
    </table></div>
  </Expander></div>
{/if}

<style>
  .models { display: grid; gap: 4px; margin: 0 -14px; padding: 0; list-style: none; container-type: inline-size; }
  li { border-radius: 22px; transition: background-color var(--glide) var(--ease); }
  .open { background: var(--wash); --ground: var(--wash2); }
  .chosen:not(.open) { background: color-mix(in oklab, var(--tint) 8%, var(--paper)); }
  .line { display: grid; grid-template-columns: minmax(0, 1fr) auto 132px 40px; align-items: center; gap: 16px; min-height: 72px; padding: 0 8px 0 0; }
  .what { display: grid; grid-template-columns: 112px minmax(0, 1fr); grid-template-rows: auto auto; align-items: center; column-gap: 20px; align-self: stretch; align-content: center; min-width: 0; padding: 10px 0 10px 14px; border: 0; border-radius: 22px; background: none; text-align: start; cursor: pointer; }
  .glyph { grid-row: 1 / 3; }
  .glyph rect { fill: color-mix(in oklab, var(--ink3) 55%, var(--paper)); transition: fill var(--shift) var(--ease); }
  .here rect, .glyph .lit { fill: color-mix(in oklch, var(--deep), var(--late) calc(var(--i) * 100%)); }
  .next { animation: next 1.6s var(--ease) infinite alternate; }
  @keyframes next { to { fill: color-mix(in oklch, var(--deep), var(--late) calc(var(--i) * 100%)); } }
  @media (prefers-reduced-motion: reduce) { .next { animation: none; } }
  .size .pace { display: none; }
  .bar { padding: 0 20px 10px 14px; }
  .name { color: var(--ink); font: 600 18px/24px var(--display); letter-spacing: -0.005em; }
  .about { color: var(--ink2); font: 500 14.5px/20px var(--text); text-wrap: balance; }
  .size { color: var(--ink2); font: 500 14.5px/20px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .does { display: grid; }
  .does button { justify-content: center; width: 100%; }
  .not { color: var(--ink3); font: var(--type-small); text-align: center; text-wrap: balance; }
  .turn { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink3); cursor: pointer; transition: rotate var(--glide) var(--ease); }
  .open .turn { rotate: 180deg; }
  .in { display: grid; gap: 16px; padding: 4px 20px 20px 146px; }
  p { margin: 0; max-width: 40em; color: var(--ink2); font: 500 15px/23px var(--text); text-wrap: pretty; }
  .warn { color: var(--ink); }
  .fine { color: var(--ink3); font: var(--type-small); }
  dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 20px; margin: 0; }
  dt { color: var(--ink3); font: 500 13.5px/18px var(--text); }
  dd { margin: 0; color: var(--ink); font: 500 15px/22px var(--text); font-variant-numeric: tabular-nums; }
  .tools { display: grid; gap: 2px; }
  .tool { display: grid; grid-template-columns: minmax(0, 1fr) auto 52px; align-items: center; gap: 14px; min-height: 48px; }
  .tool b { display: block; color: var(--ink); font: 600 15px/21px var(--text); }
  .tool small { display: block; color: var(--ink2); font: 500 14px/19px var(--text); }
  .much { color: var(--ink3); font: var(--type-small); font-variant-numeric: tabular-nums; }
  .with { justify-self: center; display: grid; color: var(--ink2); }
  .switch { position: relative; width: 44px; height: 26px; padding: 0; border: 0; border-radius: 13px; background: color-mix(in oklab, var(--ink3) 72%, var(--wash2)); cursor: pointer; transition: background-color var(--glide) var(--ease); }
  .switch::after { content: ""; position: absolute; left: 3px; top: 3px; width: 20px; height: 20px; border-radius: 50%; background: var(--paper); transition: translate var(--glide) var(--ease); }
  .switch[aria-checked="true"] { background: var(--ink); }
  .switch[aria-checked="true"]::after { translate: 18px 0; }
  .switch:disabled { opacity: var(--off); cursor: default; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; color: var(--ink); font: 500 15px/22px var(--text); }
  .foot span { flex: 1 1 100%; }
  .foot a { padding: 8px 10px; color: var(--ink2); font: var(--type-control); }
  .foot .dw-quiet { background: var(--wash2); }
  .links { display: flex; flex-wrap: wrap; }
  .links:first-child { margin-left: -10px; }
  .kind { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin: 40px 0 8px; color: var(--ink); font: 600 18px/26px var(--display); }
  .kind span { color: var(--ink2); font: 500 14.5px/20px var(--text); }
  .compare { margin-top: 20px; }
  .kind.first { margin-top: 0; }
  .chip { grid-row: 1 / 3; display: grid; justify-items: center; gap: 2px; color: var(--ink3); }
  .chip i { font: 600 11px/14px var(--text); font-style: normal; letter-spacing: 0.04em; }
  .chip.here { color: var(--deep); }
  .why { margin: -6px 0 0; padding: 0 16px 12px 146px; max-width: none; color: var(--ink3); font: var(--type-small); }
  .gate { display: grid; gap: 10px; padding: 0 20px 16px 146px; }
  .gate a { color: var(--ink); }
  .paste { display: flex; gap: 8px; }
  .paste input { flex: 1; min-width: 0; height: 40px; padding: 0 14px; border: 1px solid var(--wash2); border-radius: 20px; background: var(--paper); color: var(--ink); font: var(--type-small); }
  .more { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .hint { margin: 8px 0 0; color: var(--ink3); font: var(--type-small); text-wrap: pretty; }
  /* (The table scrolls in its own box: the page never grows to it.) */
  .compare :global(:is(.expander, .expander > .body)) { grid-template-columns: minmax(0, 1fr); }
  .scroll { overflow-x: auto; padding: 6px 0; }
  table { border-spacing: 0; font: 500 13.5px/20px var(--text); font-variant-numeric: tabular-nums; }
  th, td { padding: 8px 20px 8px 0; color: var(--ink2); text-align: start; white-space: nowrap; }
  tbody th { color: var(--ink); font-weight: 600; }
  thead th { color: var(--ink3); font-weight: 500; }
  @media (hover: hover) { li:not(.open):hover { background: color-mix(in oklab, var(--wash) 70%, var(--paper)); } .foot a:hover { color: var(--ink); } .open .get:hover { background: var(--wash2); } }
  .open .does .dw-quiet, .chosen .does .dw-quiet { background: var(--wash2); }
  @container (max-width: 720px) {
    .line { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "what does" "size does"; gap: 0 10px; padding: 0 12px 0 0; min-height: 64px; }
    .what { grid-area: what; grid-template-columns: minmax(0, 1fr); padding: 12px 0 2px 14px; }
    .glyph, .chip { display: none; }
    .why, .gate { padding-left: 14px; padding-right: 14px; }
    .size { grid-area: size; padding: 0 14px 12px; font-size: 14px; color: var(--ink3); }
    .about .pace { display: none; }
    .size .pace { display: inline; white-space: pre; }
    .does { grid-area: does; align-self: center; }
    .does button { width: auto; min-width: 104px; }
    .not { width: 104px; }
    .turn { display: none; }
    .in { padding: 4px 14px 16px; }
    .links { margin-left: -10px; }
    dl { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
</style>
