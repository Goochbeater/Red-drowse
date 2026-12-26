<script lang="ts">
  // Tidy Loom: interactive pan/zoom tree canvas directly on Drowse's authoritative loomTree.
  // Features Reingold-Tilford contour layout (across on desktop, down on upright phones),
  // viewport culling + 3-level semantic LOD for 200+ branches, Tapestry Loom actions (N-way
  // branch, continue, subtree collapse, bookmarks, recipe/surprisal/depth coloring, sibling
  // comparison with first-differing-word highlight, .tapestry import/export), keyboard nav,
  // and one-click jump to the 3D Immersive Globe or Chat.
  import { onDestroy, onMount, tick } from "svelte";
  import { Icon, IconButton, Pane, Segmented, Soft, fadeIn, fadeOut, paneIn } from "@stdlogits/logprob";
  import type { LoomTreeJSON } from "../../lib/types";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import {
    currentLoomTreeSnapshot,
    loomNavigate,
    loomStar,
    loomTree,
    refreshLoomTree,
  } from "../../lib/stores/loom.svelte";
  import { chatLog, genStatus } from "../../lib/stores/chat.svelte";
  import { sendGenerate, sendStop } from "../../lib/stores/ws.svelte";
  import { apiTree } from "../../lib/runtime/services";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import {
    openWordReading,
    setSimpleSurface,
    simpleUi,
  } from "../../lib/stores/mode.svelte";
  import { isUpright, reducedMotion } from "../../lib/simple/layout";
  import { firstDiffWordSplit } from "../../lib/simple/wordReplace";
  import { buildTidyLoom, type LoomRun, type TidyNode } from "../../lib/loom/tidyWeave";

  let {
    embedded = false,
    onopenchat,
    onopenglob,
  }: {
    embedded?: boolean;
    onopenchat?: () => void;
    onopenglob?: () => void;
  } = $props();

  type ColorMode = "depth" | "recipe" | "surprisal";

  let stageEl: HTMLElement | null = $state(null);
  let fileInputEl: HTMLInputElement | null = $state(null);
  let compareModalEl: HTMLElement | null = $state(null);
  let bookmarksEl: HTMLElement | null = $state(null);
  let viewW = $state(1000);
  let viewH = $state(640);
  let run = $state<LoomRun>("across");

  // Camera transform: screen = world * zoom + (camX, camY)
  let camX = $state(120);
  let camY = $state(280);
  let zoom = $state(0.92);
  let initializedView = false;

  // Smooth dt-independent camera spring
  let camAnimRaf: number | null = null;
  let camLastTs = 0;
  let camAnimating = false;
  const camSpring = new Soft([120, 280, 0.92], 0.26);

  // Pointer drag / pinch state
  let dragging = $state(false);
  let dragMovedDist = 0;
  let capturedPointerId: number | null = null;
  let dragStart = { x: 0, y: 0, cx: 0, cy: 0 };
  let activePointers = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  // Loom UI state
  let focusedId = $state<string | null>(null);
  let hoveredId = $state<string | null>(null);
  let branchCount = $state(3);
  let colorMode = $state<ColorMode>("depth");
  let bookmarksOpen = $state(false);
  let compareOpen = $state(false);
  let collapsedIds = $state<Set<string>>(new Set());
  let expandedLongIds = $state<Set<string>>(new Set());

  const COLOR_OPTIONS: { value: ColorMode; label: string }[] = [
    { value: "depth", label: "Depth" },
    { value: "recipe", label: "Recipe" },
    { value: "surprisal", label: "Surprise" },
  ];

  const layout = $derived.by(() => {
    void loomTree.rev;
    return buildTidyLoom({
      nodes: loomTree.nodes,
      childrenOf: loomTree.children_of,
      rootId: loomTree.root_id,
      activePath: loomTree.activePath,
      run,
      collapsedIds,
      expandedLongIds,
    });
  });

  const activeFocusId = $derived(
    (focusedId && layout.byId.has(focusedId) ? focusedId : null) ??
      (simpleUi.loomFocusNodeId && layout.byId.has(simpleUi.loomFocusNodeId) ? simpleUi.loomFocusNodeId : null) ??
      (loomTree.active_node_id && layout.byId.has(loomTree.active_node_id) ? loomTree.active_node_id : null) ??
      layout.nodes[layout.nodes.length - 1]?.id ??
      null,
  );

  const focusedNode = $derived<TidyNode | null>(
    activeFocusId ? (layout.byId.get(activeFocusId) ?? null) : null,
  );

  // Semantic LOD level
  const lod = $derived<"far" | "mid" | "close">(
    zoom < 0.45 ? "far" : zoom < 0.82 ? "mid" : "close",
  );

  // Ancestor lineage for hover highlight
  const hoveredLineage = $derived.by((): Set<string> => {
    const out = new Set<string>();
    let cur = hoveredId;
    while (cur) {
      out.add(cur);
      cur = layout.byId.get(cur)?.parentId ?? null;
    }
    return out;
  });

  // Viewport-culled visible nodes (keeps 200+ node trees smooth)
  const visibleNodes = $derived.by((): TidyNode[] => {
    const margin = 240 / Math.max(0.15, zoom);
    const minWorldX = -camX / zoom - margin;
    const maxWorldX = (viewW - camX) / zoom + margin;
    const minWorldY = -camY / zoom - margin;
    const maxWorldY = (viewH - camY) / zoom + margin;
    return layout.nodes.filter(
      (n) =>
        n.x + n.w >= minWorldX &&
        n.x <= maxWorldX &&
        n.y + n.h >= minWorldY &&
        n.y <= maxWorldY,
    );
  });

  const visibleIdSet = $derived(new Set(visibleNodes.map((n) => n.id)));

  // Edges where either parent or child is visible
  const visibleEdges = $derived.by(() => {
    const edges: Array<{ key: string; d: string; onPath: boolean; hovered: boolean; tint: string }> = [];
    for (const parent of layout.nodes) {
      if (parent.kids.length === 0) continue;
      for (const kid of parent.kids) {
        if (!visibleIdSet.has(parent.id) && !visibleIdSet.has(kid.id)) continue;
        const sx = parent.outX;
        const sy = parent.outY;
        const ex = kid.inX;
        const ey = kid.inY;
        let d: string;
        if (layout.run === "across") {
          const mx = parent.forkX ?? (sx + ex) / 2;
          d = `M ${sx} ${sy} C ${mx} ${sy}, ${mx} ${ey}, ${ex} ${ey}`;
        } else {
          const my = parent.forkY ?? (sy + ey) / 2;
          d = `M ${sx} ${sy} C ${sx} ${my}, ${ex} ${my}, ${ex} ${ey}`;
        }
        edges.push({
          key: `${parent.id}->${kid.id}`,
          d,
          onPath: parent.onPath && kid.onPath,
          hovered: hoveredLineage.has(parent.id) && hoveredLineage.has(kid.id),
          tint: tintForNode(kid),
        });
      }
    }
    return edges;
  });

  const starredNodes = $derived(
    layout.nodes.filter((n) => n.starred),
  );

  // Siblings or children to compare side by side
  const comparePeers = $derived.by((): TidyNode[] => {
    if (!focusedNode) return [];
    // If focused node is a user turn with multiple children, compare its children; else compare its siblings.
    if (focusedNode.node.role === "user" && focusedNode.kids.length >= 2) {
      return focusedNode.kids;
    }
    if (focusedNode.parentId) {
      const parent = layout.byId.get(focusedNode.parentId);
      if (parent && parent.kids.length >= 2) return parent.kids;
    }
    if (focusedNode.kids.length >= 2) return focusedNode.kids;
    return [focusedNode];
  });

  function tintForNode(item: TidyNode): string {
    const depth = layout.maxDepth > 0 ? item.depth / layout.maxDepth : 0.5;
    if (colorMode === "recipe") {
      return item.recipeTag ? (depthTint2(depth) ?? "var(--tint2)") : (depthTint(depth) ?? "var(--tint)");
    }
    if (colorMode === "surprisal") {
      // Lower mean logprob -> higher surprise -> warmer second ramp
      const lp = item.meanLogprob;
      if (lp !== null && Number.isFinite(lp)) {
        const surprise = Math.max(0, Math.min(1, -lp / 3.2));
        return surprise > 0.45 ? (depthTint2(surprise) ?? "var(--tint2)") : (depthTint(surprise) ?? "var(--tint)");
      }
    }
    return depthTint(depth) ?? "var(--tint)";
  }

  function stopCameraSpring(): void {
    camAnimating = false;
    if (camAnimRaf !== null) {
      cancelAnimationFrame(camAnimRaf);
      camAnimRaf = null;
    }
    camSpring.snap([camX, camY, zoom]);
  }

  function animateCameraTo(x: number, y: number, z: number): void {
    const clampedZ = Math.max(0.18, Math.min(1.85, z));
    if (reducedMotion()) {
      stopCameraSpring();
      camX = x;
      camY = y;
      zoom = clampedZ;
      camSpring.snap([x, y, clampedZ]);
      return;
    }
    if (!camAnimating) camSpring.snap([camX, camY, zoom]);
    camSpring.aim([x, y, clampedZ]);
    camAnimating = true;
    if (camAnimRaf !== null) return;
    camLastTs = performance.now();
    const step = (now: number) => {
      camAnimRaf = null;
      if (!camAnimating) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - camLastTs) / 1000));
      camLastTs = now;
      const moving = camSpring.step(dt);
      camX = camSpring.at[0];
      camY = camSpring.at[1];
      zoom = camSpring.at[2];
      const settled =
        !moving ||
        (Math.abs(camSpring.to[0] - camX) < 0.5 &&
          Math.abs(camSpring.to[1] - camY) < 0.5 &&
          Math.abs(camSpring.to[2] - zoom) < 0.003);
      if (settled) {
        camX = camSpring.to[0];
        camY = camSpring.to[1];
        zoom = camSpring.to[2];
        camSpring.snap([camX, camY, zoom]);
        camAnimating = false;
        return;
      }
      camAnimRaf = requestAnimationFrame(step);
    };
    camAnimRaf = requestAnimationFrame(step);
  }

  function stepZoom(factor: number): void {
    const targetZ = Math.max(0.18, Math.min(1.85, zoom * factor));
    const cx = viewW / 2;
    const cy = viewH / 2;
    const wx = (cx - camX) / zoom;
    const wy = (cy - camY) / zoom;
    animateCameraTo(cx - wx * targetZ, cy - wy * targetZ, targetZ);
  }

  function fitAll(immediate = false): void {
    if (layout.nodes.length === 0) return;
    const { minX, minY, maxX, maxY } = layout.bounds;
    const padX = 72;
    const padTop = 92;
    const padBottom = embedded ? 52 : 120;
    const spanW = Math.max(120, maxX - minX);
    const spanH = Math.max(120, maxY - minY);
    const availW = Math.max(200, viewW - padX * 2);
    const availH = Math.max(180, viewH - padTop - padBottom);
    const nextZoom = Math.max(0.22, Math.min(1.05, Math.min(availW / spanW, availH / spanH)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const tx = viewW / 2 - cx * nextZoom;
    const ty = padTop + availH / 2 - cy * nextZoom;
    if (immediate) {
      camX = tx;
      camY = ty;
      zoom = nextZoom;
    } else {
      animateCameraTo(tx, ty, nextZoom);
    }
  }

  function centerOnNode(item: TidyNode, nextZoom = Math.max(zoom, 0.9)): void {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2;
    animateCameraTo(viewW / 2 - cx * nextZoom, viewH / 2 - cy * nextZoom, nextZoom);
  }

  function updateSize(): void {
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    viewW = Math.max(300, rect.width);
    viewH = Math.max(260, rect.height);
    run = isUpright(viewW, viewH) ? "down" : "across";
  }

  onMount(() => {
    updateSize();
    const ro = new ResizeObserver(updateSize);
    if (stageEl) ro.observe(stageEl);
    void tick().then(() => {
      if (layout.nodes.length > 0) {
        const focus = focusedNode;
        if (focus && layout.nodes.length > 14) {
          centerOnNode(focus, 0.9);
        } else {
          fitAll(true);
        }
        initializedView = true;
      }
    });
    return () => {
      ro.disconnect();
      if (camAnimRaf !== null) cancelAnimationFrame(camAnimRaf);
    };
  });

  onDestroy(() => {
    if (camAnimRaf !== null) cancelAnimationFrame(camAnimRaf);
  });

  $effect(() => {
    if (!initializedView && layout.nodes.length > 0) {
      fitAll(true);
      initializedView = true;
    }
  });

  $effect(() => {
    if (!compareOpen) return;
    const opener = focusOpener();
    void tick().then(() => {
      if (compareModalEl) (tabStops(compareModalEl)[0] ?? compareModalEl).focus({ preventScroll: true });
    });
    return () => {
      returnFocus(opener, null, compareModalEl);
    };
  });

  $effect(() => {
    if (!bookmarksOpen) return;
    const opener = focusOpener();
    void tick().then(() => {
      if (bookmarksEl) (tabStops(bookmarksEl)[0] ?? bookmarksEl).focus({ preventScroll: true });
    });
    return () => {
      returnFocus(opener, null, bookmarksEl);
    };
  });

  // ---- Pointer pan & zoom ----
  function onPointerDown(e: PointerEvent): void {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, a, .toolbar-area, .side-drawer, .compare-modal, .zoom-dock")) return;
    stopCameraSpring();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      dragging = true;
      dragMovedDist = 0;
      capturedPointerId = null;
      dragStart = { x: e.clientX, y: e.clientY, cx: camX, cy: camY };
    } else if (activePointers.size === 2) {
      dragging = false;
      const pts = [...activePointers.values()];
      pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchStartZoom = zoom;
      try { stageEl?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    }
  }

  function onPointerMove(e: PointerEvent): void {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1 && dragging) {
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      dragMovedDist = Math.max(dragMovedDist, Math.hypot(dx, dy));
      if (dragMovedDist > 5 && capturedPointerId !== e.pointerId) {
        capturedPointerId = e.pointerId;
        try { stageEl?.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
      if (dragMovedDist > 3) {
        camX = dragStart.cx + dx;
        camY = dragStart.cy + dy;
      }
    } else if (activePointers.size === 2 && stageEl) {
      const pts = [...activePointers.values()];
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const rect = stageEl.getBoundingClientRect();
      zoomAt(midX - rect.left, midY - rect.top, pinchStartZoom * (dist / pinchStartDist));
    }
  }

  function onPointerUp(e: PointerEvent): void {
    activePointers.delete(e.pointerId);
    if (capturedPointerId === e.pointerId) {
      capturedPointerId = null;
      try {
        if (stageEl?.hasPointerCapture(e.pointerId)) stageEl.releasePointerCapture(e.pointerId);
      } catch { /* ignore */ }
    }
    if (activePointers.size < 2) pinchStartDist = 0;
    if (activePointers.size === 1) {
      const [rem] = [...activePointers.values()];
      dragging = true;
      dragStart = { x: rem.x, y: rem.y, cx: camX, cy: camY };
    } else if (activePointers.size === 0) {
      dragging = false;
    }
  }

  function zoomAt(screenX: number, screenY: number, nextZoom: number): void {
    const clamped = Math.max(0.18, Math.min(1.85, nextZoom));
    const wx = (screenX - camX) / zoom;
    const wy = (screenY - camY) / zoom;
    zoom = clamped;
    camX = screenX - wx * clamped;
    camY = screenY - wy * clamped;
  }

  function onWheel(e: WheelEvent): void {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".side-drawer, .compare-modal")) return;
    e.preventDefault();
    stopCameraSpring();
    if (!stageEl) return;
    if (e.ctrlKey || e.metaKey) {
      const rect = stageEl.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.008);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, zoom * factor);
    } else {
      camX -= e.deltaX;
      camY -= e.deltaY;
    }
  }

  // ---- Node actions ----
  async function selectNode(item: TidyNode): Promise<void> {
    if (dragMovedDist > 6) return;
    focusedId = item.id;
    simpleUi.loomFocusNodeId = item.id;
    if (loomTree.active_node_id !== item.id && !genStatus.active) {
      await loomNavigate(item.id);
    }
  }

  async function openNodeInChat(item: TidyNode): Promise<void> {
    dragMovedDist = 0;
    await selectNode(item);
    if (onopenchat) onopenchat();
    else setSimpleSurface("chat");
  }

  async function inspectFirstWord(item: TidyNode): Promise<void> {
    dragMovedDist = 0;
    await selectNode(item);
    if (onopenchat) onopenchat();
    else setSimpleSurface("chat");
    await tick();
    const idx = chatLog.turns.findIndex((t) => t.nodeId === item.id);
    if (idx >= 0) {
      openWordReading(idx, 0, { channel: "response" });
    }
  }

  async function branchFromFocus(): Promise<void> {
    if (genStatus.active || !focusedNode) return;
    const node = focusedNode.node;
    // Branching an assistant node spawns N new siblings under its parent; branching a user node generates N replies under it.
    const parentId = node.role === "assistant" && node.parent_id ? node.parent_id : node.id;
    await sendGenerate({
      parent_node_id: parentId,
      n: branchCount,
      generate_seat: "assistant",
    });
  }

  async function continueFromFocus(): Promise<void> {
    if (genStatus.active || !focusedNode) return;
    const node = focusedNode.node;
    await sendGenerate({
      parent_node_id: node.id,
      append_same_role: node.role === "assistant",
      n: 1,
      generate_seat: "assistant",
    });
  }

  function toggleCollapse(id: string): void {
    const next = new Set(collapsedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    collapsedIds = next;
  }

  function toggleExpandLong(id: string): void {
    const next = new Set(expandedLongIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedLongIds = next;
  }

  async function toggleStar(item: TidyNode): Promise<void> {
    await loomStar(item.id, !item.starred);
  }

  // ---- Tapestry export & import ----
  function exportTapestry(): void {
    const snap = currentLoomTreeSnapshot();
    if (!snap) {
      pushToast("No conversation tree to export yet.", { kind: "warning" });
      return;
    }
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(snap.name || "drowse-loom").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.tapestry.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushToast("Exported Loom tree as .tapestry.json.", { kind: "info" });
  }

  async function onImportTapestry(e: Event): Promise<void> {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as LoomTreeJSON;
      if (!parsed || !Array.isArray(parsed.nodes) || !parsed.root_id) {
        throw new Error("Invalid tapestry file");
      }
      await apiTree.restore(parsed);
      await refreshLoomTree(true);
      collapsedIds = new Set();
      await tick();
      fitAll();
      pushToast("Imported Loom tree.", { kind: "info" });
    } catch {
      pushToast("That file could not be imported as a Loom tree.", { kind: "error" });
    }
  }

  // ---- Keyboard navigation ----
  function onKeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    if (e.key === "Escape") {
      if (compareOpen) { compareOpen = false; e.preventDefault(); return; }
      if (bookmarksOpen) { bookmarksOpen = false; e.preventDefault(); return; }
      if (!embedded) {
        e.preventDefault();
        if (onopenchat) onopenchat();
        else setSimpleSurface("chat");
      }
      return;
    }
    if (e.key === "f" || e.key === "0") { e.preventDefault(); fitAll(); return; }
    if (e.key === "+" || e.key === "=") { e.preventDefault(); stepZoom(1.22); return; }
    if (e.key === "-") { e.preventDefault(); stepZoom(1 / 1.22); return; }
    if (!focusedNode) return;
    if (e.key === "b") { e.preventDefault(); void branchFromFocus(); return; }
    if (e.key === "s") { e.preventDefault(); void toggleStar(focusedNode); return; }
    if (e.key === "Enter") { e.preventDefault(); void openNodeInChat(focusedNode); return; }

    const vertical = run === "down";
    const toParent = vertical ? (e.key === "ArrowUp" || e.key === "k") : (e.key === "ArrowLeft" || e.key === "h");
    const toChild = vertical ? (e.key === "ArrowDown" || e.key === "j") : (e.key === "ArrowRight" || e.key === "l");
    const prevSib = vertical ? (e.key === "ArrowLeft" || e.key === "h") : (e.key === "ArrowUp" || e.key === "k");
    const nextSib = vertical ? (e.key === "ArrowRight" || e.key === "l") : (e.key === "ArrowDown" || e.key === "j");
    if (!toParent && !toChild && !prevSib && !nextSib) return;
    e.preventDefault();

    let targetNode: TidyNode | null = null;
    if (toParent && focusedNode.parentId) {
      targetNode = layout.byId.get(focusedNode.parentId) ?? null;
    } else if (toChild && focusedNode.kids.length > 0) {
      targetNode = focusedNode.kids.find((k) => k.onPath) ?? focusedNode.kids[0];
    } else if ((prevSib || nextSib) && focusedNode.parentId) {
      const parent = layout.byId.get(focusedNode.parentId);
      if (parent && parent.kids.length > 1) {
        const idx = parent.kids.findIndex((k) => k.id === focusedNode.id);
        const nextIdx = prevSib ? Math.max(0, idx - 1) : Math.min(parent.kids.length - 1, idx + 1);
        targetNode = parent.kids[nextIdx] ?? null;
      }
    }
    if (targetNode) {
      dragMovedDist = 0;
      void selectNode(targetNode);
      centerOnNode(targetNode, zoom);
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div
  bind:this={stageEl}
  class="loom-stage"
  class:dragging
  class:embedded
  role="region"
  aria-label="Conversation Loom"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
  onwheel={onWheel}
>
  <input
    bind:this={fileInputEl}
    type="file"
    accept=".json,.tapestry"
    class="sr-only"
    onchange={onImportTapestry}
  />

  <!-- Top floating toolbar -->
  <div class="toolbar-area">
    <Pane class="loom-bar" radius="var(--r-pill)" pad="var(--s1)">
      <div class="bar-group">
        <div class="branch-stepper">
          <button
            type="button"
            class="step-btn"
            aria-label="Fewer branches"
            disabled={branchCount <= 1}
            onclick={() => { branchCount = Math.max(1, branchCount - 1); }}
          >
            <Icon name="minus" size={13} />
          </button>
          <button
            type="button"
            class="bar-primary"
            disabled={genStatus.active || !focusedNode}
            onclick={() => void branchFromFocus()}
          >
            <Icon name="branch" size={14} />
            <span>Branch {branchCount} {branchCount === 1 ? "way" : "ways"}</span>
          </button>
          <button
            type="button"
            class="step-btn"
            aria-label="More branches"
            disabled={branchCount >= 12}
            onclick={() => { branchCount = Math.min(12, branchCount + 1); }}
          >
            <Icon name="plus" size={13} />
          </button>
        </div>

        {#if genStatus.active}
          <button type="button" class="bar-btn" onclick={sendStop}>
            <Icon name="stop" size={14} />
            <span>Stop</span>
          </button>
        {:else}
          <button
            type="button"
            class="bar-btn"
            disabled={!focusedNode}
            onclick={() => void continueFromFocus()}
          >
            <span>Continue</span>
          </button>
        {/if}

        <button
          type="button"
          class="bar-btn"
          aria-pressed={compareOpen}
          disabled={comparePeers.length < 2}
          onclick={() => { compareOpen = !compareOpen; bookmarksOpen = false; }}
        >
          <span>Compare</span>
        </button>
      </div>

      <div class="bar-group">
        <Segmented
          label="Color threads by"
          options={COLOR_OPTIONS}
          value={colorMode}
          onchange={(v) => { colorMode = v; }}
        />

        <button
          type="button"
          class="bar-btn"
          aria-label={`Bookmarks (${starredNodes.length})`}
          aria-pressed={bookmarksOpen}
          onclick={() => { bookmarksOpen = !bookmarksOpen; compareOpen = false; }}
        >
          <Icon name="star" size={14} />
          <span>{starredNodes.length}</span>
        </button>

        <button type="button" class="bar-btn" data-tip="Export .tapestry JSON" onclick={exportTapestry}>
          <span>Export</span>
        </button>
        <button type="button" class="bar-btn" data-tip="Import .tapestry JSON" onclick={() => fileInputEl?.click()}>
          <span>Import</span>
        </button>

        <IconButton icon="focus" label="Fit all branches (F)" onclick={() => fitAll()} />
        {#if !embedded}
          <button
            type="button"
            class="bar-btn"
            data-tip="View as 3D sphere"
            onclick={() => {
              if (onopenglob) onopenglob();
              else setSimpleSurface("immersive");
            }}
          >
            <Icon name="globe" size={15} />
            <span>Globe</span>
          </button>
        {/if}
      </div>
    </Pane>
  </div>

  {#if layout.nodes.length === 0}
    <div class="loom-empty">
      <p class="empty-title">No branches yet</p>
      <p class="empty-sub">Send a message in Chat, or use the composer below to start a branch here.</p>
      {#if !embedded}
        <button
          type="button"
          class="bar-primary"
          onclick={() => { if (onopenchat) onopenchat(); else setSimpleSurface("chat"); }}
        >
          Back to chat
        </button>
      {/if}
    </div>
  {:else}
    <!-- World transform layer -->
    <div
      class="world"
      style:transform={`translate3d(${camX}px, ${camY}px, 0) scale(${zoom})`}
    >
      <svg class="edges-svg" aria-hidden="true">
        {#each visibleEdges as edge (edge.key)}
          <path
            d={edge.d}
            class="edge"
            class:on={edge.onPath}
            class:hovered={edge.hovered}
            style:--edge-tint={edge.tint}
          />
        {/each}
      </svg>

      {#each visibleNodes as item (item.id)}
        {@const isFocused = item.id === activeFocusId}
        {@const isHovered = hoveredLineage.has(item.id)}
        {@const tint = tintForNode(item)}
        {@const isExpandedLong = expandedLongIds.has(item.id)}
        {#if lod === "far"}
          <button
            type="button"
            class="lod-far"
            class:on={item.onPath}
            class:focused={isFocused}
            class:user={item.node.role === "user"}
            style:left={`${item.x}px`}
            style:top={`${item.y}px`}
            style:width={`${item.w}px`}
            style:height={`${item.h}px`}
            style:--node-tint={tint}
            aria-label={`${item.node.role === "user" ? "Prompt" : "Reply"}: ${item.previewHead.slice(0, 60)}`}
            onclick={() => void selectNode(item)}
            ondblclick={() => void openNodeInChat(item)}
            onmouseenter={() => { hoveredId = item.id; }}
            onmouseleave={() => { if (hoveredId === item.id) hoveredId = null; }}
          >
            <span class="far-bar"></span>
            <span class="far-meta">{item.wordCount}w{#if item.starred} ★{/if}</span>
          </button>
        {:else}
          <article
            class="node-card"
            class:on={item.onPath}
            class:focused={isFocused}
            class:hovered={isHovered}
            class:user={item.node.role === "user"}
            class:mid={lod === "mid"}
            class:expanded={isExpandedLong}
            style:left={`${item.x}px`}
            style:top={`${item.y}px`}
            style:width={`${item.w}px`}
            style:min-height={`${item.h}px`}
            style:--node-tint={tint}
            onmouseenter={() => { hoveredId = item.id; }}
            onmouseleave={() => { if (hoveredId === item.id) hoveredId = null; }}
          >
            <div
              class="card-hit"
              role="button"
              tabindex="0"
              aria-pressed={isFocused}
              onclick={() => void selectNode(item)}
              ondblclick={() => void openNodeInChat(item)}
              onkeydown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void openNodeInChat(item); }
                else if (e.key === " ") { e.preventDefault(); void selectNode(item); }
              }}
            >
              <header class="card-head">
                <span class="role-dot"></span>
                <span class="role-name">{item.node.role === "user" ? "You" : "Model"}</span>
                {#if item.recipeTag}
                  <span class="tag-pill">{item.recipeTag}</span>
                {/if}
                {#if item.firstDiff}
                  <span class="diff-pill">→ {item.firstDiff}</span>
                {/if}
                <span class="word-meta">{item.wordCount}w</span>
              </header>

              <p class="card-text">
                {item.previewHead}
                {#if item.previewTail && !isExpandedLong}
                  <span class="fold-mid"> … </span>{item.previewTail}
                {/if}
              </p>
            </div>

            {#if lod === "close"}
              <footer class="card-foot">
                <button
                  type="button"
                  class="foot-btn"
                  class:starred={item.starred}
                  aria-label={item.starred ? "Remove bookmark" : "Bookmark passage"}
                  onclick={() => void toggleStar(item)}
                >
                  <Icon name="star" size={13} />
                </button>
                {#if item.node.role === "assistant" && (item.node.tokens?.length ?? 0) > 0}
                  <button type="button" class="foot-text" onclick={() => void inspectFirstWord(item)}>
                    Read
                  </button>
                {/if}
                {#if item.isLong}
                  <button type="button" class="foot-text" onclick={() => toggleExpandLong(item.id)}>
                    {isExpandedLong ? "Fold" : "More"}
                  </button>
                {/if}
                {#if item.kids.length > 0 || item.hiddenCount > 0}
                  <button type="button" class="foot-text" onclick={() => toggleCollapse(item.id)}>
                    {item.hiddenCount > 0 ? `+${item.hiddenCount}` : "Hide"}
                  </button>
                {/if}
                <button type="button" class="foot-text push-right" onclick={() => void openNodeInChat(item)}>
                  Open
                </button>
              </footer>
            {/if}
          </article>
        {/if}
      {/each}
    </div>

    <!-- Bottom-left zoom controls & status -->
    <div class="zoom-dock" role="group" aria-label="Zoom controls">
      <button type="button" class="z-btn" aria-label="Zoom out" onclick={() => stepZoom(1 / 1.22)}>
        <Icon name="minus" size={13} />
      </button>
      <button type="button" class="z-read" data-tip="Fit all branches (F)" onclick={() => fitAll()}>
        {Math.round(zoom * 100)}%
      </button>
      <button type="button" class="z-btn" aria-label="Zoom in" onclick={() => stepZoom(1.22)}>
        <Icon name="plus" size={13} />
      </button>
      <span class="z-count" aria-hidden="true">· {layout.nodes.length} {layout.nodes.length === 1 ? "passage" : "passages"}</span>
    </div>
  {/if}

  <!-- Bookmarks side drawer -->
  {#if bookmarksOpen}
    <div
      bind:this={bookmarksEl}
      class="side-drawer"
      role="dialog"
      aria-label="Bookmarked passages"
      tabindex="-1"
      onkeydown={(e) => { if (bookmarksEl) containTab(e, bookmarksEl); }}
      in:paneIn={{ duration: 220 }}
      out:fadeOut
    >
      <Pane class="drawer-pane">
        <header class="drawer-head">
          <h3>Bookmarks</h3>
          <IconButton icon="close" label="Close bookmarks" onclick={() => { bookmarksOpen = false; }} />
        </header>
        <div class="drawer-body">
          {#if starredNodes.length === 0}
            <p class="drawer-empty">Star any passage on the Loom to keep it here.</p>
          {:else}
            {#each starredNodes as item (item.id)}
              <button
                type="button"
                class="bm-row"
                onclick={() => {
                  dragMovedDist = 0;
                  void selectNode(item);
                  centerOnNode(item, 0.95);
                }}
              >
                <span class="bm-role">{item.node.role === "user" ? "You" : "Model"}</span>
                <span class="bm-text">{item.previewHead}</span>
              </button>
            {/each}
          {/if}
        </div>
      </Pane>
    </div>
  {/if}

  <!-- Compare siblings modal -->
  {#if compareOpen && comparePeers.length >= 2}
    {@const refPeer = comparePeers[0]}
    <div class="compare-scrim" aria-hidden="true" onclick={() => { compareOpen = false; }} in:fadeIn out:fadeOut></div>
    <div
      bind:this={compareModalEl}
      class="compare-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Compare branches"
      tabindex="-1"
      onkeydown={(e) => { if (compareModalEl) containTab(e, compareModalEl); }}
      in:paneIn={{ duration: 220 }}
      out:fadeOut
    >
      <Pane class="compare-pane">
        <header class="drawer-head">
          <h3>Compare {comparePeers.length} branches</h3>
          <IconButton icon="close" label="Close comparison" onclick={() => { compareOpen = false; }} />
        </header>
        <div class="compare-cols">
          {#each comparePeers as peer, idx (peer.id)}
            {@const split = idx === 0 ? null : firstDiffWordSplit(peer.node.text, refPeer.node.text)}
            <div class="cmp-card" class:active={peer.onPath}>
              <div class="cmp-head">
                <span class="cmp-num">Branch {idx + 1}</span>
                {#if peer.recipeTag}
                  <span class="tag-pill">{peer.recipeTag}</span>
                {:else}
                  <span class="cmp-plain">Unsteered</span>
                {/if}
                <button
                  type="button"
                  class="foot-text push-right"
                  onclick={() => {
                    compareOpen = false;
                    void openNodeInChat(peer);
                  }}
                >
                  Open
                </button>
              </div>
              <p class="cmp-body">
                {#if split && !split.same}
                  <span class="cmp-same">{split.prefix}</span><mark class="cmp-diff">{split.restA}</mark>
                {:else}
                  {peer.node.text}
                {/if}
              </p>
            </div>
          {/each}
        </div>
      </Pane>
    </div>
  {/if}
</div>

<style>
  .loom-stage {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 360px;
    overflow: hidden;
    background: var(--paper);
    touch-action: none;
    user-select: none;
    cursor: grab;
  }
  .loom-stage.dragging { cursor: grabbing; }

  .toolbar-area {
    position: absolute;
    top: var(--s3);
    left: var(--s4);
    right: var(--s4);
    z-index: 20;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }
  .toolbar-area :global(.loom-bar) {
    pointer-events: auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--s2);
    max-width: 100%;
    padding: var(--s1) var(--s2);
  }
  .bar-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1);
  }
  @media (max-width: 820px) {
    .toolbar-area :global(.loom-bar) {
      flex-wrap: nowrap;
      justify-content: flex-start;
      overflow-x: auto;
      scrollbar-width: none;
      -webkit-overflow-scrolling: touch;
      border-radius: var(--r-pill);
    }
    .toolbar-area :global(.loom-bar)::-webkit-scrollbar { display: none; }
    .bar-group {
      flex-wrap: nowrap;
      flex: none;
    }
  }
  .branch-stepper {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-pill);
    background: var(--wash);
  }
  .step-btn {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink2);
    cursor: pointer;
  }
  .step-btn:hover:not(:disabled) { background: var(--paper); color: var(--ink); }
  .step-btn:disabled { opacity: 0.35; cursor: default; }

  .bar-primary, .bar-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    font: var(--type-control);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), opacity var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .bar-primary {
    background: var(--ink);
    color: var(--paper);
  }
  .bar-primary:hover:not(:disabled) { opacity: 0.88; }
  .bar-primary:disabled { opacity: 0.4; cursor: default; }
  .bar-btn {
    background: transparent;
    color: var(--ink2);
  }
  .bar-btn:hover:not(:disabled), .bar-btn[aria-pressed="true"] {
    background: var(--wash);
    color: var(--ink);
  }
  .bar-btn:disabled { opacity: 0.38; cursor: default; }

  .loom-empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--s3);
    padding: var(--s6);
    text-align: center;
  }
  .empty-title {
    margin: 0;
    color: var(--ink);
    font: var(--type-heading);
  }
  .empty-sub {
    margin: 0;
    max-width: 40ch;
    color: var(--ink2);
    font: var(--type-small);
  }

  /* ---- World transform ---- */
  .world {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    will-change: transform;
  }
  .edges-svg {
    position: absolute;
    left: 0;
    top: 0;
    width: 1px;
    height: 1px;
    overflow: visible;
    pointer-events: none;
  }
  .edge {
    fill: none;
    stroke: color-mix(in oklch, var(--edge-tint) 32%, var(--ink3));
    stroke-width: 1.8;
    stroke-linecap: round;
    transition: stroke-width var(--fast) var(--ease), stroke var(--fast) var(--ease);
  }
  .edge.on {
    stroke: var(--edge-tint);
    stroke-width: 2.8;
  }
  .edge.hovered {
    stroke: var(--ink);
    stroke-width: 2.6;
  }

  /* ---- LOD Far ---- */
  .lod-far {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    padding: 0 var(--s3);
    border: 2px solid transparent;
    border-radius: var(--r-row);
    background: color-mix(in oklch, var(--node-tint) 16%, var(--wash));
    cursor: pointer;
    transition: border-color var(--fast) var(--ease), background-color var(--fast) var(--ease);
  }
  .lod-far.user { background: var(--wash2); }
  .lod-far.on { border-color: var(--node-tint); }
  .lod-far.focused { border-color: var(--ink); }
  .far-bar {
    flex: 1 1 auto;
    height: 8px;
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--node-tint) 56%, transparent);
  }
  .far-meta {
    flex: none;
    color: var(--ink2);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }

  /* ---- LOD Mid & Close ---- */
  .node-card {
    position: absolute;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    border-radius: var(--r-row);
    background: var(--wash);
    border: 1.5px solid transparent;
    box-shadow: 0 2px 10px color-mix(in oklch, var(--ink) 5%, transparent);
    transition: border-color var(--fast) var(--ease), background-color var(--fast) var(--ease), box-shadow var(--fast) var(--ease);
  }
  .node-card.user {
    background: var(--wash2);
  }
  .node-card.on {
    background: var(--paper);
    border-color: color-mix(in oklch, var(--node-tint) 60%, transparent);
    box-shadow: 0 6px 20px color-mix(in oklch, var(--ink) 8%, transparent);
  }
  .node-card.hovered {
    border-color: color-mix(in oklch, var(--ink) 45%, transparent);
  }
  .node-card.focused {
    border-color: var(--ink);
  }

  .card-hit {
    padding: var(--s3);
    display: grid;
    gap: 6px;
    cursor: pointer;
  }
  .card-hit:focus-visible {
    outline: 2px solid var(--ink);
    outline-offset: -2px;
    border-radius: var(--r-row);
  }
  .card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .role-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--node-tint);
    flex: none;
  }
  .role-name {
    color: var(--ink3);
    font: var(--type-meta);
  }
  .tag-pill, .diff-pill {
    max-width: 140px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 1px 7px;
    border-radius: var(--r-pill);
    font: var(--type-meta);
  }
  .tag-pill {
    background: color-mix(in oklch, var(--node-tint) 18%, var(--paper));
    color: var(--ink);
  }
  .diff-pill {
    background: var(--wash2);
    color: var(--ink2);
  }
  .word-meta {
    margin-left: auto;
    color: var(--ink3);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .card-text {
    margin: 0;
    color: var(--ink);
    font: var(--type-small);
    line-height: 20px;
    overflow-wrap: anywhere;
  }
  .node-card:not(.expanded) .card-text {
    display: -webkit-box;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .node-card.mid .card-text {
    -webkit-line-clamp: 3;
    line-clamp: 3;
  }
  .node-card.expanded .card-text {
    max-height: 360px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .fold-mid {
    color: var(--ink3);
  }

  .card-foot {
    display: flex;
    align-items: center;
    gap: var(--s2);
    padding: 0 var(--s3) var(--s2);
  }
  .foot-btn {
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
  .foot-btn:hover { background: var(--wash2); color: var(--ink); }
  .foot-btn.starred { color: var(--node-tint); }
  .foot-text {
    padding: 2px 4px;
    border: 0;
    background: transparent;
    color: var(--ink3);
    font: var(--type-meta);
    cursor: pointer;
  }
  .foot-text:hover { color: var(--ink); }
  .push-right { margin-left: auto; }

  .zoom-dock {
    position: absolute;
    left: var(--s4);
    bottom: var(--s3);
    z-index: 16;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 32px;
    padding: 0 var(--s2) 0 4px;
    border-radius: var(--r-pill);
    background: var(--pane-bg);
    -webkit-backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat));
    backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat));
    border: 1px solid var(--pane-edge);
    color: var(--ink3);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .z-btn {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink2);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .z-btn:hover { background: var(--wash); color: var(--ink); }
  .z-read {
    padding: 0 6px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--ink2);
    font: inherit;
    cursor: pointer;
  }
  .z-read:hover { color: var(--ink); }
  .z-count { padding-left: 2px; }
  .side-drawer:focus, .compare-modal:focus { outline: none; }

  /* ---- Bookmarks drawer ---- */
  .side-drawer {
    position: absolute;
    top: 76px;
    right: var(--s4);
    bottom: var(--s4);
    z-index: 25;
    width: min(320px, calc(100% - var(--s4) * 2));
  }
  .side-drawer :global(.drawer-pane) {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--s3) var(--s3) var(--s2) var(--s4);
  }
  .drawer-head h3 {
    margin: 0;
    color: var(--ink);
    font: var(--type-heading);
    letter-spacing: -0.02em;
  }
  .drawer-body {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: var(--s1) var(--s2) var(--s3);
    display: grid;
    gap: 4px;
    align-content: start;
  }
  .drawer-empty {
    margin: var(--s3) var(--s2);
    color: var(--ink3);
    font: var(--type-small);
  }
  .bm-row {
    display: grid;
    gap: 2px;
    padding: var(--s2) var(--s3);
    border: 0;
    border-radius: var(--r-in, var(--r-box));
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .bm-row:hover { background: var(--wash); }
  .bm-role { color: var(--ink3); font: var(--type-meta); }
  .bm-text {
    color: var(--ink);
    font: var(--type-small);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  /* ---- Compare modal ---- */
  .compare-scrim {
    position: fixed;
    inset: 0;
    z-index: 48;
    background: color-mix(in oklab, var(--wash2) 72%, transparent);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
  }
  .compare-modal {
    position: fixed;
    inset: 50% auto auto 50%;
    translate: -50% -50%;
    z-index: 49;
    width: min(860px, calc(100vw - var(--s5) * 2));
    max-height: calc(100dvh - var(--s6) * 2);
  }
  .compare-modal :global(.compare-pane) {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - var(--s6) * 2);
    overflow: hidden;
  }
  .compare-cols {
    flex: 1 1 auto;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: var(--s3);
    padding: var(--s2) var(--s4) var(--s4);
  }
  .cmp-card {
    display: grid;
    gap: var(--s2);
    align-content: start;
    padding: var(--s3);
    border-radius: var(--r-in, var(--r-row));
    background: var(--wash);
  }
  .cmp-card.active {
    background: var(--paper);
    box-shadow: inset 0 0 0 1.5px var(--tint);
  }
  .cmp-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s2);
  }
  .cmp-num { color: var(--ink); font: var(--type-control); }
  .cmp-plain { color: var(--ink3); font: var(--type-meta); }
  .cmp-body {
    margin: 0;
    color: var(--ink);
    font: var(--type-small);
    line-height: 22px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .cmp-same { color: var(--ink2); }
  .cmp-diff {
    padding: 1px 2px;
    border-radius: 4px;
    background: color-mix(in oklch, var(--tint) 22%, transparent);
    color: var(--ink);
  }

  @media (prefers-reduced-motion: reduce) {
    .bar-primary:active, .bar-btn:active { scale: none; }
  }
  @media (max-width: 720px) {
    .toolbar-area { left: var(--s2); right: var(--s2); top: var(--s2); }
    .zoom-dock { display: none; }
  }
</style>
