let pen: CanvasRenderingContext2D | null = null;
/** About where on the window someone is writing in a field: the end of what stands before the caret, on the line it is in. */
export function caretAt(field: HTMLTextAreaElement | HTMLInputElement): { x: number; y: number } {
  const box = field.getBoundingClientRect(), own = getComputedStyle(field), left = parseFloat(own.paddingLeft), room = Math.max(1, box.width - left - parseFloat(own.paddingRight));
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  pen.font = own.font;
  const before = field.value.slice(0, field.selectionEnd ?? field.value.length), wide = pen.measureText(before.slice(before.lastIndexOf("\n") + 1).slice(-400)).width;
  return { x: box.left + left + (wide % room), y: Math.min(box.bottom, box.top + field.scrollHeight - field.scrollTop) - parseFloat(own.lineHeight) / 2 };
}
