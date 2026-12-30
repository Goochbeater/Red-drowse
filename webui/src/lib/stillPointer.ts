// What a picture tells of the place under the pointer it works out as the pointer moves. Where the page is scrolled, or the
// window gets another size, under a pointer that stays, something else is under it and no browser says so: it is told here,
// as if the pointer had moved there.

/** At most so often, in ms. */
const EVERY = 60;

export function watchStillPointer(): () => void {
  let at: { x: number; y: number; id: number; type: string } | null = null, timer = 0;
  const moved = (event: PointerEvent): void => { if (event.isTrusted) at = event.pointerType === "touch" || event.buttons ? null : { x: event.clientX, y: event.clientY, id: event.pointerId, type: event.pointerType }; };
  const gone = (event: PointerEvent): void => { if (!event.relatedTarget) at = null; };
  const tell = (): void => {
    timer = 0;
    if (at) document.elementFromPoint(at.x, at.y)?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, composed: true, clientX: at.x, clientY: at.y, pointerId: at.id, pointerType: at.type, isPrimary: true }));
  };
  const passed = (): void => { if (at && !timer) timer = window.setTimeout(tell, EVERY); };
  const options = { capture: true, passive: true } as const;
  addEventListener("pointermove", moved, options);
  addEventListener("pointerdown", moved, options);
  addEventListener("pointerout", gone, options);
  addEventListener("scroll", passed, options);
  addEventListener("resize", passed, options);
  return () => { clearTimeout(timer); removeEventListener("pointermove", moved, options); removeEventListener("pointerdown", moved, options); removeEventListener("pointerout", gone, options); removeEventListener("scroll", passed, options); removeEventListener("resize", passed, options); };
}
