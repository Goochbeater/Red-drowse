// What to do where a browser can't run a model: which one to use in its place. (Never the one that was just tried.)
import type { BrowserRuntimeClass } from "@stdlogits/drowse/webui/lib/runtime/contracts";

export function recoveryGuidance(runtime: BrowserRuntimeClass | null, apple: boolean): string {
  const agent = navigator.userAgent, mac = /Macintosh|Mac OS X/i.test(agent);
  if (apple) return "On an iPhone or iPad, Drowse needs Safari 26 or later.";
  if (runtime === "desktop-webkit") return "In Safari, Drowse needs version 26 on macOS 26. Lockdown Mode can turn WebGPU off.";
  if (runtime === "desktop-gecko") return mac ? "Update Firefox, or use Safari, Chrome, Edge, Brave or Arc." : "Update Firefox, or use Chrome, Edge or Brave.";
  const own = /Firefox|FxiOS/i.test(agent) ? "Firefox" : /Edg\//i.test(agent) ? "Edge" : /Chrome|CriOS|Chromium/i.test(agent) ? "Chrome" : /Safari/i.test(agent) ? "Safari" : null;
  const others = [...(mac ? ["Safari"] : []), "Firefox", "Chrome", "Edge"].filter((name) => name !== own);
  return `Try an up-to-date ${others.slice(0, -1).join(", ")} or ${others.at(-1)} on a device with WebGPU.`;
}
