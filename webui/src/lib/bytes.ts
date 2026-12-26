/** A size as people read it, in decimal units as browsers and systems report storage: `0 B`, `612 MB`, `1.7 GB`. */
export function bytesText(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes, unit = 0;
  while (unit < units.length - 1 && (value < 9.95 ? Math.round(value * 10) / 10 : Math.round(value)) >= 1000) { value /= 1000; unit += 1; }
  return `${unit > 0 && value < 9.95 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}
