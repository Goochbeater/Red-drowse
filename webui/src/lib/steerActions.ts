// The one way into the recipe. Every steering term is made here and lands as a chip in the
// composer's strip, open, so its editor shows under the chips for its strength (the Inspector keeps
// what it shows, so a Push from a token's view leaves the token in view): "+ Steer"'s
// pickers (panels/rack/SteerPicker.svelte) and the one-click Push and Silence on the instruments'
// rows (the lens's words, the SAE's features, a unit's view, the token view's units and heads, the
// Units room). Nothing else edits a strength.
//
// A unit's term queues behind a running reply like every rack edit; its chip opens once it lands
// (RecipeBar holds an open term while a rack edit is queued).
import { openTermEditor } from "./stores/selection.svelte";
import {
  ATOM_DEFAULT_ALPHA,
  addJLensToRack,
  addManifoldToRack,
  addSaeToRack,
  addSLensToRack,
  addSubspaceToRack,
  lensTokenText,
  patchSteerEntry,
  setSteerLabel,
  setUnitTerm,
  steerRack,
} from "./stores/steering.svelte";
import { lensSourceState, type LensNamespace } from "./stores/instruments.svelte";
import { sessionState } from "./stores/session.svelte";
import { fitsAttention } from "./stores/units.svelte";
import { publishedStrength, wordStrength } from "./simple/strengths";
import type { Variant } from "./types";
import { parseUnit } from "./units";
import { UNIT_ABLATE_ALPHA, UNIT_PUSH_ALPHA, canPush, canSilence } from "./unitTerms";

/** The strength a new atom takes. A word that is to be said (R lens) starts where the model was measured to stand it well. A
 *  push adds up over the layers it acts at, so one that is to have been read (S lens) shares the same out over its lens's. */
export function atomStrength(mode: "jlens" | "slens" | "sae"): number {
  if (mode === "sae") return ATOM_DEFAULT_ALPHA;
  const { first } = wordStrength(sessionState.info?.model_id), layersOf = (family: string) => lensSourceState.sources.find((one) => one.family === family && one.active === true)?.layers?.out?.length ?? 0;
  if (mode === "jlens") return first;
  return Math.max(0.01, Math.round((100 * first * (layersOf("R") || 8)) / (layersOf("S") || 24)) / 100);
}

/** Open a racked term's chip for its strength, keeping the selection the Inspector shows. */
export function openTerm(name: string): void {
  openTermEditor(name);
}

/** Push an MLP neuron or an OV neuron along its write, on ``pole`` (``-``: its − pole, a negative
 *  strength). One already pushed keeps its strength and takes the pole; one silenced is pushed at
 *  the default. Behind a running reply the choice is made when the queued edit lands, against the
 *  rack as the edits before it left it, so the last click wins. A head, an expert or a QK neuron
 *  has no push: nothing changes and the answer is null. Else the answer is the rack key. */
export function pushUnit(id: string, pole: "+" | "-" = "+"): string | null {
  const ref = parseUnit(id);
  if (!ref || !canPush(ref.kind)) return null;
  const name = setUnitTerm(ref.id, (held) => {
    const strength = held !== null && !held.ablate && held.alpha !== 0 ? Math.abs(held.alpha) : UNIT_PUSH_ALPHA;
    return { ablate: false, alpha: pole === "-" ? -strength : strength };
  });
  if (name !== null) openTerm(name);
  return name;
}

/** Silence a unit: hold it at its neutral mean (exact mean-ablation). One already silenced keeps
 *  its strength (decided when the edit lands, as for a push). Null for a QK neuron where the
 *  runtime can't. */
export function silenceUnit(id: string): string | null {
  const ref = parseUnit(id);
  if (!ref || !canSilence(ref.kind, fitsAttention())) return null;
  const name = setUnitTerm(ref.id, (held) => (held?.ablate ? held : { ablate: true, alpha: UNIT_ABLATE_ALPHA }));
  if (name !== null) openTerm(name);
  return name;
}

/** A lens token: a word (``stars``), or a vocabulary id with the text it decodes to (the token
 *  views name a token by id, since two ids can decode to one text). */
export type LensToken = { word: string } | { id: number; text: string };

/** Push toward a lens token: as said (``jlens/``, toward saying it) or as read (``slens/``, toward
 *  having read it). Callers check the word resolves (``validateLensToken``); the engine checks it
 *  again when it composes. A term already there that removes the token turns into a push. */
export function pushLensToken(token: LensToken, namespace: LensNamespace): string | null {
  let bare: string;
  if ("id" in token) {
    lensTokenText.set(token.id, token.text);
    bare = `#${token.id}`;
  } else {
    bare = token.word.trim().replace(/^[js]lens\//u, "");
  }
  if (!bare) return null;
  const name = `${namespace}/${bare}`;
  if (namespace === "jlens") addJLensToRack(bare, atomStrength("jlens"));
  else addSLensToRack(bare, atomStrength("slens"));
  return pushAtom(name, namespace);
}

/** Push along an SAE feature's decoder row (``sae/<id>``). */
export function pushFeature(featureId: number): string | null {
  if (!Number.isInteger(featureId) || featureId < 0) return null;
  addSaeToRack(featureId);
  return pushAtom(`sae/${featureId}`, "sae");
}

function pushAtom(name: string, mode: "jlens" | "slens" | "sae"): string | null {
  const entry = steerRack.entries.get(name);
  if (!entry) return null;
  if (entry.mode === mode && entry.ablate) patchSteerEntry(name, { ablate: false, alpha: atomStrength(mode) }, [mode]);
  openTerm(name);
  return name;
}

/** Push toward a flat fit (a concept, or a flat fan like personas) by its rack key
 *  (``namespace/name``), at a node when ``label`` names one (a concept's pole). Flat terms share
 *  one strength. A term already there moves to the node. */
export function pushConcept(key: string, variant: Variant, label: string | null = null): string {
  const fresh = !steerRack.entries.has(key);
  addSubspaceToRack(key, variant);
  if (label !== null) setSteerLabel(key, label);
  // (A new one starts at what the model stands well.)
  const stands = fresh ? publishedStrength(sessionState.info?.model_id, key, label ?? "") : null;
  if (stands) patchSteerEntry(key, { along: stands.first }, ["subspace"]);
  openTerm(key);
  return key;
}

/** Steer to a position on a curved manifold: a node (``label``), or its first one. A term already
 *  there moves to the node. */
export function pushPosition(key: string, variant: Variant, label: string | null = null): string {
  addManifoldToRack(key, variant);
  if (label !== null) setSteerLabel(key, label);
  openTerm(key);
  return key;
}
