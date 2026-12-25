// The colour a tip takes: that of the kind of neuron it is about, or the page's own.
import { theme } from "@stdlogits/drowse/webui/lib/theme";
import { dyed } from "./kinds";

export function tint(kind: number | null) {
  const { style } = document.documentElement;
  if (kind !== null) style.setProperty("--petal", dyed(kind, theme.mode === "dark"));
  else if (style.getPropertyValue("--petal")) style.removeProperty("--petal");
}
