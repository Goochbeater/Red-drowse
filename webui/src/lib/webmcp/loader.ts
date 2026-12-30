// The page's actions as tools: for a browser's agent through WebMCP, where the browser has it, and for a script on the page
// through `window.drowse`, in any browser. The tools (about 90 KB of schemas and handlers) load when one of them asks.
type Tools = typeof import("./index");
type Script = typeof import("./script");

let loading: Promise<Tools> | null = null;
let started: Tools | null = null;
interface Part { attach: (tools: Tools) => () => void; detach?: () => void }
const parts = new Set<Part>();

/** The tools, running, with every mounted part of the app in them. */
export function startTools(): Promise<Tools> {
  return loading ??= import("./index").then((tools) => {
    tools.startWebMcp(true, true);
    started = tools;
    for (const part of parts) part.detach = part.attach(tools);
    return tools;
  }).catch((error) => { loading = null; throw error; });
}

/** Whether the browser itself asks a page for tools. */
export const browserAsks = (): boolean =>
  typeof document !== "undefined" && typeof (document as Document & { modelContext?: { registerTool?: unknown } }).modelContext?.registerTool === "function";

/** Gives the tools a mounted part of the app, now or once they start. */
export function attachTools(attach: Part["attach"]): () => void {
  const part: Part = { attach };
  parts.add(part);
  if (started) part.detach = attach(started);
  return () => { parts.delete(part); part.detach?.(); };
}

export const refreshTools = (): void => started?.refreshWebMcp();

const SCRIPT = ["help", "tools", "describe", "call", "models", "open", "generate", "activations", "vector", "vectors"] as const satisfies readonly (keyof Script)[];

/** `window.drowse`: what a script, the console or an assistant that can run JavaScript calls. */
export function offerScript(): void {
  const own = Object.fromEntries(SCRIPT.map((name) => [name, async (...args: unknown[]) => {
    await startTools();
    return ((await import("./script"))[name] as (...args: unknown[]) => unknown)(...args);
  }]));
  Object.defineProperty(window, "drowse", { configurable: true, value: Object.freeze(own) });
  console.info("Scripts can use this page. drowse.help() lists what there is.");
}
