<script lang="ts">
  // Toast host — renders ``toasts.entries`` in the bottom-right corner.
  // Each toast auto-dismisses after its ``ttlMs`` fires (paused under the
  // pointer or focus); the ✕ dismisses early.  Toasts with ``ttlMs === null``
  // are sticky — long-running async work (extract / clone) drives a single
  // toast from kickoff to completion via ``updateToast``.

  import { onDestroy } from "svelte";
  import { Icon } from "@stdlogits/logprob";
  import { dismissToast, toasts } from "./stores.svelte";
  import { afloat, noticeIn, noticeOut } from "./ui/notice";

  // Track which toast ids have an active timer so we don't re-schedule
  // dismissal every time the entries array reshuffles.  Sticky entries
  // (``ttlMs === null``) never enter the set and never get scheduled.
  interface ToastTimer {
    handle: ReturnType<typeof setTimeout> | null;
    remaining: number;
    startedAt: number;
    paused: boolean;
  }

  const timers = new Map<number, ToastTimer>();

  function finish(id: number): void {
    const timer = timers.get(id);
    if (timer && timer.handle !== null) clearTimeout(timer.handle);
    timers.delete(id);
    dismissToast(id);
  }

  function arm(id: number, timer: ToastTimer): void {
    if (timer.remaining <= 0) {
      finish(id);
      return;
    }
    timer.startedAt = performance.now();
    timer.paused = false;
    timer.handle = setTimeout(() => finish(id), timer.remaining);
  }

  function pause(id: number): void {
    const timer = timers.get(id);
    if (!timer || timer.paused || timer.handle === null) return;
    clearTimeout(timer.handle);
    timer.handle = null;
    timer.remaining = Math.max(0, timer.remaining - (performance.now() - timer.startedAt));
    timer.paused = true;
  }

  function resume(id: number): void {
    const timer = timers.get(id);
    if (!timer || !timer.paused) return;
    arm(id, timer);
  }

  $effect(() => {
    for (const t of toasts.entries) {
      if (t.ttlMs === null || timers.has(t.id)) continue;
      const timer: ToastTimer = {
        handle: null,
        remaining: t.ttlMs,
        startedAt: 0,
        paused: false,
      };
      timers.set(t.id, timer);
      arm(t.id, timer);
    }
    const visibleIds = new Set(toasts.entries.map((toast) => toast.id));
    for (const [id, timer] of timers) {
      if (visibleIds.has(id)) continue;
      if (timer.handle !== null) clearTimeout(timer.handle);
      timers.delete(id);
    }
  });

  onDestroy(() => {
    for (const timer of timers.values()) {
      if (timer.handle !== null) clearTimeout(timer.handle);
    }
    timers.clear();
  });
</script>

<div class="toaster" role="region" aria-label="Notifications" {@attach afloat}>
  {#each toasts.entries as t (t.id)}
    <div
      class="notice toast"
      data-catch
      class:warning={t.kind === "warning"}
      class:error={t.kind === "error"}
      role={t.kind === "error" ? "alert" : "status"}
      aria-live={t.kind === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      in:noticeIn
      out:noticeOut
      onpointerenter={() => pause(t.id)}
      onpointerleave={() => resume(t.id)}
      onfocusin={() => pause(t.id)}
      onfocusout={(event) => {
        if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
          resume(t.id);
        }
      }}
    >
      <i class="edge" aria-hidden="true"></i>
      <div class="says">
        <strong>{t.message}</strong>
        {#if t.detail}
          <span>{t.detail}</span>
        {/if}
      </div>
      <button
        type="button"
        class="dismiss"
        aria-label={`Dismiss notification: ${t.message}`}
        onclick={() => finish(t.id)}
      ><Icon name="close" /></button>
    </div>
  {/each}
</div>

<style>
  /* An error is told by its role and its words, not a colour (Logprob has none for it). */
  .toaster { z-index: 70; display: flex; flex-direction: column; align-items: flex-end; gap: var(--s2); pointer-events: none; }
  .toast { flex-wrap: nowrap; gap: 8px; max-width: 100%; }
  .toast .says { flex: 1 1 auto; }
  .dismiss { position: relative; display: grid; flex: none; place-items: center; align-self: start; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ink2); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .dismiss:hover { background: color-mix(in oklab, var(--ink) 10%, transparent); color: var(--ink); }
  .dismiss:active { scale: 0.97; }
  @media (max-width: 720px), (pointer: coarse) { .dismiss { width: 44px; height: 44px; } }
</style>
