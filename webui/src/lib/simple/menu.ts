/** The keyboard goes into the menu with it, and up and down in it. */
export function inMenu(node: HTMLElement, { column, top, bottom, under = false, close }: { /** What it stands over, by the right edge of which it ends. */ column: HTMLElement; /** Between which lines of the window there is room for it. */ top: number; bottom: number; /** Under the button, where there is room: what is over it is being read. */ under?: boolean; close: () => void }): void {
  const all = (): HTMLElement[] => [...node.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)")];
  // (It stays in the window and clear of what is above and below the chat: over the button where there is room, else under it, else beside it.)
  const box = node.getBoundingClientRect(), by = node.parentElement!.getBoundingClientRect(), over = box.right - column.getBoundingClientRect().right, lack = top + 6 - box.top;
  if (over > 0) node.style.left = `${-over}px`;
  if (lack > 0 || (under && by.bottom + 12 + box.height < bottom)) node.style.bottom = by.bottom + 12 + box.height < bottom ? `${-box.height - 6}px` : `calc(100% + ${6 - lack}px)`;
  all()[0]?.focus({ preventScroll: true });
  node.addEventListener("keydown", (event) => {
    const items = all(), at = items.indexOf(document.activeElement as HTMLElement), to = event.key === "ArrowDown" ? (at + 1) % items.length : event.key === "ArrowUp" ? (at - 1 + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    if (to >= 0) { event.preventDefault(); event.stopPropagation(); items[to]?.focus(); }
    else if (event.key === "Tab") close();
  });
}
