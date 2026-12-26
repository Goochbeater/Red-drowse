<script lang="ts">
  // Immersive 3D Spherical Glass Globe: renders Drowse's conversation tree on a rotatable frosted
  // sphere in pure Logprob style (no lantern, candle, silk, or botanical motifs). Uses upright
  // yaw/pitch inertia (GlobeSpin), subtle meridian wireframes, depth-ramp geodesic threads,
  // perspective-sorted frosted glass passage cards, and calm click-to-focus navigation.
  import { onDestroy, onMount } from "svelte";
  import { Icon, Pane, Soft } from "@stdlogits/logprob";
  import type { LoomNodeJSON } from "../../lib/types";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { loomNavigate, loomTree } from "../../lib/stores/loom.svelte";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { sendGenerate } from "../../lib/stores/ws.svelte";
  import { setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { reducedMotion } from "../../lib/simple/layout";
  import {
    GlobeSpin,
    MIDDLE,
    arrangeGlobe,
    sized,
    stands,
    sum,
    unit,
    type GlobeItem,
    type GlobePlace,
    type V3,
  } from "../../lib/loom/globe";

  let {
    onopenchat,
    onopenloom,
  }: {
    onopenchat?: () => void;
    onopenloom?: () => void;
  } = $props();

  interface TreeEntry {
    id: string;
    node: LoomNodeJSON;
    parentIdx: number;
    depth: number;
    order: number;
    onPath: boolean;
    snippet: string;
  }

  interface ProjectedCard {
    entry: TreeEntry;
    sx: number;
    sy: number;
    z: number;
    scale: number;
    opacity: number;
    tint: string;
    pos3d: V3;
  }

  interface ProjectedThread {
    key: string;
    d: string;
    onPath: boolean;
    opacity: number;
    tint: string;
  }

  let stageEl: HTMLElement | null = $state(null);
  let width = $state(1000);
  let height = $state(640);
  let zoomScale = $state(1);
  let focusedId = $state<string | null>(null);
  let dragging = $state(false);
  let renderTick = $state(0);

  const spin = new GlobeSpin();
  const zoomSpring = new Soft([1], 0.24);
  let previousPlaces = new Map<string, GlobePlace>();
  let rafId: number | null = null;
  let lastFrameMs = 0;
  let pointerId: number | null = null;
  let pointerCaptured = false;
  let lastPointer = { x: 0, y: 0, t: 0 };
  let movedDist = 0;

  const entries = $derived.by((): TreeEntry[] => {
    void loomTree.rev;
    if (!loomTree.root_id || !loomTree.nodes.has(loomTree.root_id)) return [];
    const pathSet = new Set(loomTree.activePath);
    const root = loomTree.nodes.get(loomTree.root_id)!;
    const skipRoot = root.parent_id === null && root.role === "system" && !root.text.trim();
    const startIds = skipRoot ? (loomTree.children_of.get(loomTree.root_id) ?? []) : [loomTree.root_id];

    const out: TreeEntry[] = [];
    const visit = (id: string, parentIdx: number, depth: number, order: number) => {
      const node = loomTree.nodes.get(id);
      if (!node) return;
      const myIdx = out.length;
      const clean = node.text.replace(/\s+/g, " ").trim();
      const snippet = clean.length > 96 ? `${clean.slice(0, 94)}…` : clean || "(empty)";
      out.push({
        id,
        node,
        parentIdx,
        depth,
        order,
        onPath: pathSet.has(id),
        snippet,
      });
      const kids = loomTree.children_of.get(id) ?? [];
      kids.forEach((cid, k) => visit(cid, myIdx, depth + 1, k));
    };
    startIds.forEach((id, k) => visit(id, -1, 0, k));
    return out;
  });

  const maxDepth = $derived(entries.reduce((m, e) => Math.max(m, e.depth), 0));

  const globeModel = $derived.by(() => {
    const aspect = width / Math.max(1, height);
    const heart = 44;
    const items: GlobeItem[] = entries.map((e) => ({
      key: e.id,
      up: e.parentIdx,
      long: e.node.role === "user" ? 112 : 148,
      wide: e.node.role === "user" ? 110 : 138,
      order: e.order,
      on: e.onPath,
    }));
    const radius = sized(items, heart);
    const places = arrangeGlobe(items, heart, radius, aspect, previousPlaces);

    const coords: V3[] = entries.map((e, i) => {
      const place = places.get(e.id);
      if (!place) return [0, 0, 1];
      const { at, to } = stands(place, radius);
      const a = (MIDDLE * items[i].long) / radius;
      return unit(sum(at, Math.cos(a), to, Math.sin(a)));
    });
    return { radius, coords, places };
  });

  $effect(() => {
    previousPlaces = globeModel.places;
  });

  const sphereRadiusPx = $derived(Math.min(width, height) * 0.38 * zoomScale);
  const focal = $derived(sphereRadiusPx * 2.9);

  function projectPoint(p: V3): { sx: number; sy: number; z: number; persp: number } {
    const [rx, ry, rz] = spin.project(p);
    const dist = Math.max(0.5, focal - rz * sphereRadiusPx);
    const persp = focal / dist;
    return {
      sx: width / 2 + rx * sphereRadiusPx * persp,
      sy: height / 2 + ry * sphereRadiusPx * persp,
      z: rz,
      persp,
    };
  }

  // Subtle glass meridian hairlines
  const meridians = $derived.by((): string[] => {
    void renderTick;
    const paths: string[] = [];
    const latLines = [-0.55, 0, 0.55];
    for (const lat of latLines) {
      const r = Math.cos(lat);
      const y = Math.sin(lat);
      let d = "";
      for (let i = 0; i <= 48; i += 1) {
        const a = (i / 48) * Math.PI * 2;
        const pt = projectPoint([r * Math.cos(a), y, r * Math.sin(a)]);
        d += `${i === 0 ? "M" : "L"} ${pt.sx.toFixed(1)} ${pt.sy.toFixed(1)} `;
      }
      paths.push(d);
    }
    for (let k = 0; k < 4; k += 1) {
      const lon = (k / 4) * Math.PI;
      let d = "";
      for (let i = 0; i <= 48; i += 1) {
        const a = (i / 48) * Math.PI * 2;
        const pt = projectPoint([Math.cos(a) * Math.cos(lon), Math.sin(a), Math.cos(a) * Math.sin(lon)]);
        d += `${i === 0 ? "M" : "L"} ${pt.sx.toFixed(1)} ${pt.sy.toFixed(1)} `;
      }
      paths.push(d);
    }
    return paths;
  });

  const projected = $derived.by((): { cards: ProjectedCard[]; threads: ProjectedThread[] } => {
    void renderTick;
    const { coords } = globeModel;
    const rawPts = coords.map((p) => projectPoint(p));
    const cards: ProjectedCard[] = entries.map((entry, idx) => {
      const pt = rawPts[idx];
      const depth = maxDepth > 0 ? entry.depth / maxDepth : 0.5;
      const tint = entry.node.applied_steering?.trim()
        ? (depthTint2(depth) ?? "var(--tint2)")
        : (depthTint(depth) ?? "var(--tint)");
      const frontness = (pt.z + 1) / 2;
      const scale = Math.max(0.52, Math.min(1.12, 0.58 + frontness * 0.5));
      const baseOp = entry.onPath ? 0.34 + frontness * 0.66 : 0.14 + frontness * 0.72;
      return {
        entry,
        sx: pt.sx,
        sy: pt.sy,
        z: pt.z,
        scale,
        opacity: Math.max(0.12, Math.min(1, baseOp)),
        tint,
        pos3d: coords[idx],
      };
    });

    const threads: ProjectedThread[] = [];
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i];
      if (e.parentIdx < 0) continue;
      const a = coords[e.parentIdx];
      const b = coords[i];
      const mid = unit(sum(a, 0.5, b, 0.5));
      const p0 = projectPoint(a);
      const pm = projectPoint(mid);
      const p1 = projectPoint(b);
      const avgZ = (p0.z + p1.z) / 2;
      const onPath = e.onPath && entries[e.parentIdx].onPath;
      const depth = maxDepth > 0 ? e.depth / maxDepth : 0.5;
      const tint = e.node.applied_steering?.trim()
        ? (depthTint2(depth) ?? "var(--tint2)")
        : (depthTint(depth) ?? "var(--tint)");
      threads.push({
        key: `${entries[e.parentIdx].id}->${e.id}`,
        d: `M ${p0.sx.toFixed(1)} ${p0.sy.toFixed(1)} Q ${pm.sx.toFixed(1)} ${pm.sy.toFixed(1)} ${p1.sx.toFixed(1)} ${p1.sy.toFixed(1)}`,
        onPath,
        opacity: Math.max(0.08, Math.min(0.95, (onPath ? 0.3 : 0.12) + ((avgZ + 1) / 2) * (onPath ? 0.65 : 0.45))),
        tint,
      });
    }

    // Keep stable DOM order; z-index handles back-to-front painter layering without 60fps DOM thrashing.
    return { cards, threads };
  });

  function startLoop(): void {
    if (rafId !== null) return;
    lastFrameMs = performance.now();
    const tickFrame = (now: number) => {
      rafId = null;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
      lastFrameMs = now;
      const calm = reducedMotion();
      // Nothing loops when idle: zero perpetual drift; only animate during drag, inertia, focus, or zoom.
      spin.idleDrift = 0;
      const spinning = spin.step(dt, calm);
      const zooming = zoomSpring.step(dt);
      zoomScale = zoomSpring.at[0];
      renderTick += 1;
      if (spinning || zooming || dragging) {
        rafId = requestAnimationFrame(tickFrame);
      }
    };
    rafId = requestAnimationFrame(tickFrame);
  }

  function updateBounds(): void {
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    width = Math.max(300, rect.width);
    height = Math.max(260, rect.height);
    renderTick += 1;
  }

  onMount(() => {
    updateBounds();
    const ro = new ResizeObserver(updateBounds);
    if (stageEl) ro.observe(stageEl);

    // Focus the active node cleanly at launch
    const focusTarget = simpleUi.loomFocusNodeId ?? loomTree.active_node_id;
    const idx = entries.findIndex((e) => e.id === focusTarget);
    if (idx >= 0 && globeModel.coords[idx]) {
      focusedId = entries[idx].id;
      spin.face(globeModel.coords[idx], true);
    }
    startLoop();
    return () => {
      ro.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  });

  onDestroy(() => {
    if (rafId !== null) cancelAnimationFrame(rafId);
  });

  function onPointerDown(e: PointerEvent): void {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".globe-controls, .g-open")) return;
    pointerId = e.pointerId;
    pointerCaptured = false;
    dragging = true;
    movedDist = 0;
    spin.hold();
    lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() };
  }

  function onPointerMove(e: PointerEvent): void {
    if (!dragging || e.pointerId !== pointerId) return;
    const now = performance.now();
    const dx = e.clientX - lastPointer.x;
    const dy = e.clientY - lastPointer.y;
    const dt = Math.max(0.004, (now - lastPointer.t) / 1000);
    movedDist += Math.hypot(dx, dy);
    if (!pointerCaptured && movedDist > 5) {
      pointerCaptured = true;
      try { stageEl?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
    if (movedDist > 3) {
      const scale = Math.max(180, sphereRadiusPx);
      spin.drag((dx / scale) * 1.45, (dy / scale) * 1.45, dt);
      lastPointer = { x: e.clientX, y: e.clientY, t: now };
      renderTick += 1;
    }
  }

  function onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== pointerId) return;
    if (pointerCaptured) {
      try {
        if (stageEl?.hasPointerCapture(e.pointerId)) stageEl.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }
    }
    dragging = false;
    pointerId = null;
    pointerCaptured = false;
    if (movedDist > 4) startLoop();
  }

  function aimZoom(next: number): void {
    const clamped = Math.max(0.65, Math.min(1.65, next));
    if (reducedMotion()) {
      zoomSpring.snap([clamped]);
      zoomScale = clamped;
      renderTick += 1;
      return;
    }
    zoomSpring.aim([clamped]);
    startLoop();
  }

  function onWheel(e: WheelEvent): void {
    e.preventDefault();
    aimZoom(zoomSpring.to[0] * Math.exp(-e.deltaY * 0.0014));
  }

  async function focusCard(card: ProjectedCard): Promise<void> {
    if (movedDist > 8) return;
    focusedId = card.entry.id;
    simpleUi.loomFocusNodeId = card.entry.id;
    spin.face(card.pos3d, false);
    startLoop();
    if (loomTree.active_node_id !== card.entry.id && !genStatus.active) {
      await loomNavigate(card.entry.id);
    }
  }

  async function openCardInChat(card: ProjectedCard): Promise<void> {
    focusedId = card.entry.id;
    simpleUi.loomFocusNodeId = card.entry.id;
    if (loomTree.active_node_id !== card.entry.id && !genStatus.active) {
      await loomNavigate(card.entry.id);
    }
    if (onopenchat) onopenchat();
    else setSimpleSurface("chat");
  }

  async function branchFocused(): Promise<void> {
    if (genStatus.active) return;
    const id = focusedId ?? loomTree.active_node_id;
    if (!id) return;
    const node = loomTree.nodes.get(id);
    if (!node) return;
    const parentId = node.role === "assistant" && node.parent_id ? node.parent_id : node.id;
    await sendGenerate({ parent_node_id: parentId, n: 3, generate_seat: "assistant" });
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (onopenloom) onopenloom();
      else setSimpleSurface("loom");
    } else if (e.key === "r" || e.key === "0") {
      e.preventDefault();
      spin.reset(false);
      aimZoom(1);
    } else if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      aimZoom(zoomSpring.to[0] * 1.18);
    } else if (e.key === "-") {
      e.preventDefault();
      aimZoom(zoomSpring.to[0] / 1.18);
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div
  bind:this={stageEl}
  class="globe-stage"
  class:dragging
  role="region"
  aria-label="Immersive 3D conversation globe"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onwheel={onWheel}
>
  <!-- Subtle glass sphere backdrop + meridians + geodesic threads -->
  <svg class="globe-svg" width={width} height={height} aria-hidden="true">
    <circle
      cx={width / 2}
      cy={height / 2}
      r={sphereRadiusPx}
      class="sphere-shell"
    />
    {#each meridians as d, i (i)}
      <path {d} class="meridian" />
    {/each}
    {#each projected.threads as t (t.key)}
      <path
        d={t.d}
        class="g-thread"
        class:on={t.onPath}
        style:opacity={t.opacity}
        style:--t-tint={t.tint}
      />
    {/each}
  </svg>

  <!-- Perspective-layered frosted glass passage cards (stable DOM order, z-index painter layering) -->
  {#each projected.cards as card (card.entry.id)}
    {@const isFocused = card.entry.id === (focusedId ?? loomTree.active_node_id)}
    {@const isBack = card.z < -0.18}
    <div
      class="g-card"
      class:on={card.entry.onPath}
      class:focused={isFocused}
      class:back={isBack}
      class:user={card.entry.node.role === "user"}
      style:transform={`translate3d(${card.sx.toFixed(1)}px, ${card.sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${card.scale.toFixed(3)})`}
      style:opacity={card.opacity.toFixed(3)}
      style:z-index={Math.round((card.z + 1) * 100)}
      style:--c-tint={card.tint}
    >
      <button
        type="button"
        class="g-hit"
        tabindex={isBack ? -1 : 0}
        aria-pressed={isFocused}
        onclick={() => void focusCard(card)}
        ondblclick={() => void openCardInChat(card)}
      >
        <span class="g-meta">
          <span class="g-dot"></span>
          <span>{card.entry.node.role === "user" ? "You" : "Model"}</span>
          {#if card.entry.node.applied_steering?.trim()}
            <span class="g-steer">{card.entry.node.applied_steering.trim()}</span>
          {/if}
        </span>
        <span class="g-text">{card.entry.snippet}</span>
      </button>
      {#if isFocused && !isBack}
        <button
          type="button"
          class="g-open"
          onclick={() => void openCardInChat(card)}
        >
          Open
        </button>
      {/if}
    </div>
  {/each}

  {#if entries.length === 0}
    <div class="globe-empty">
      <p>Send a message in Chat to explore the conversation in three dimensions.</p>
    </div>
  {/if}

  <!-- Floating bottom controls -->
  <div class="globe-controls">
    <Pane class="ctrl-pane" radius="var(--r-pill)" pad="var(--s1)">
      <button
        type="button"
        class="ctrl-btn"
        onclick={() => { spin.reset(false); aimZoom(1); }}
      >
        <Icon name="focus" size={14} />
        <span class="wide-only">Reset view</span><span class="narrow-only">Reset</span>
      </button>
      <button
        type="button"
        class="ctrl-btn"
        disabled={genStatus.active || entries.length === 0}
        onclick={() => void branchFocused()}
      >
        <Icon name="branch" size={14} />
        <span class="wide-only">Branch 3 ways</span><span class="narrow-only">Branch 3</span>
      </button>
      <button
        type="button"
        class="ctrl-btn"
        onclick={() => { if (onopenloom) onopenloom(); else setSimpleSurface("loom"); }}
      >
        <span>Loom</span>
      </button>
      <button
        type="button"
        class="ctrl-primary"
        onclick={() => { if (onopenchat) onopenchat(); else setSimpleSurface("chat"); }}
      >
        <span class="wide-only">Open in chat</span><span class="narrow-only">Chat</span>
      </button>
    </Pane>
  </div>
</div>

<style>
  .globe-stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--paper);
    touch-action: none;
    user-select: none;
    cursor: grab;
  }
  .globe-stage.dragging { cursor: grabbing; }

  .globe-svg {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .sphere-shell {
    fill: color-mix(in oklab, var(--wash) 46%, transparent);
    stroke: var(--pane-edge);
    stroke-width: 1;
  }
  .meridian {
    fill: none;
    stroke: color-mix(in oklch, var(--ink3) 14%, transparent);
    stroke-width: 0.9;
  }
  .g-thread {
    fill: none;
    stroke: color-mix(in oklch, var(--t-tint) 50%, var(--ink3));
    stroke-width: 1.4;
    stroke-linecap: round;
  }
  .g-thread.on {
    stroke: var(--t-tint);
    stroke-width: 2.4;
  }

  .g-card {
    position: absolute;
    left: 0;
    top: 0;
    width: 212px;
    border: 1px solid var(--pane-edge);
    border-radius: var(--r-row);
    background: var(--pane-bg);
    -webkit-backdrop-filter: blur(12px) saturate(1.4);
    backdrop-filter: blur(12px) saturate(1.4);
    will-change: transform, opacity;
    transition: border-color var(--fast) var(--ease);
  }
  .g-card.back {
    pointer-events: none;
  }
  .g-card.on {
    border-color: color-mix(in oklch, var(--c-tint) 68%, var(--pane-edge));
    box-shadow: 0 8px 24px color-mix(in oklch, var(--ink) 8%, transparent);
  }
  .g-card.focused {
    border-color: var(--ink);
  }
  .g-card.user {
    width: 184px;
  }
  .g-hit {
    width: 100%;
    display: grid;
    gap: 4px;
    padding: 10px 12px;
    border: 0;
    border-radius: inherit;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .g-open {
    position: absolute;
    top: 7px;
    right: 8px;
    height: 22px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-pill);
    background: var(--ink);
    color: var(--paper);
    font: var(--type-meta);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease);
  }
  .g-open:hover { opacity: 0.88; }

  .g-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .g-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--c-tint);
    flex: none;
  }
  .g-steer {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--ink2);
  }
  .g-text {
    color: var(--ink);
    font: var(--type-small);
    line-height: 18px;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .globe-empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    color: var(--ink3);
    font: var(--type-small);
    text-align: center;
    padding: var(--s5);
    pointer-events: none;
  }

  .globe-controls {
    position: absolute;
    left: 50%;
    bottom: var(--s4);
    translate: -50% 0;
    z-index: 250;
    max-width: calc(100vw - var(--s4) * 2);
  }
  .globe-controls :global(.ctrl-pane) {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: flex-start;
    gap: var(--s1);
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
    padding: var(--s1);
  }
  .globe-controls :global(.ctrl-pane)::-webkit-scrollbar { display: none; }
  .ctrl-btn, .ctrl-primary {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    font: var(--type-control);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), opacity var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .narrow-only { display: none; }
  @media (max-width: 560px) {
    .wide-only { display: none; }
    .narrow-only { display: inline; }
    .ctrl-btn, .ctrl-primary {
      height: 34px;
      padding: 0 var(--s2);
      font-size: 13px;
    }
    .g-card { width: min(192px, 56vw); }
    .g-card.user { width: min(168px, 50vw); }
  }
  .ctrl-btn {
    background: transparent;
    color: var(--ink2);
  }
  .ctrl-btn:hover:not(:disabled) { background: var(--wash); color: var(--ink); }
  .ctrl-btn:disabled { opacity: 0.4; cursor: default; }
  .ctrl-primary {
    background: var(--ink);
    color: var(--paper);
  }
  .ctrl-primary:hover { opacity: 0.88; }
  .ctrl-btn:active, .ctrl-primary:active { scale: 0.97; }
  @media (prefers-reduced-motion: reduce) {
    .ctrl-btn:active, .ctrl-primary:active { scale: none; }
  }
</style>
