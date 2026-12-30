// Which changes of the app's view Back undoes (lib/viewSteps).
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { alike, stepFor, stepOf, withStep } = await server.ssrLoadModule("/src/lib/viewSteps.ts");
  const chat = { mode: "simple", room: "workbench/", surface: "chat", over: null, dialog: false, word: null, share: null, focus: null, field: { side: "mlp", layer: null }, unit: null, circuit: { node: null, thinking: false, at: null, pressed: null } };
  const word = (token, tab = "instead") => ({ ...chat, over: "word", word: { node: "a", turn: 1, token, channel: "response", tab } });
  const loom = { ...chat, surface: "loom" }, neurons = { ...chat, surface: "neurons" }, layer = { ...neurons, field: { side: "mlp", layer: 3 } }, neuron = (id) => ({ ...layer, unit: { id, pole: "+" } });
  const box = { ...chat, surface: "circuits", circuit: { node: "a", thinking: false, at: { position: 4, layer: 2, id: 9 }, pressed: null } }, circuits = { ...box, circuit: { ...box.circuit, at: null } };
  const technical = (room) => ({ ...chat, mode: "technical", room });

  assert.equal(stepFor(chat, word(2), null), "push", "a word that is opened");
  assert.equal(stepFor(word(2), word(3), chat), "replace", "another in its place");
  assert.equal(stepFor(word(2), word(2, "layers"), chat), "replace", "another way of reading it");
  assert.equal(stepFor(word(2, "layers"), box, chat), "push", "what led to it");
  assert.equal(stepFor(chat, loom, null), "push", "another view");
  assert.equal(stepFor(neurons, layer, chat), "push", "a layer");
  assert.equal(stepFor(layer, neuron("L3n1"), neurons), "push", "a neuron in it");
  assert.equal(stepFor(neuron("L3n1"), neuron("L3n2"), layer), "replace", "the next one");
  assert.equal(stepFor({ ...box, circuit: { ...box.circuit, at: null, pressed: { index: 1, layer: 2, id: 9, text: "a" } } }, box, chat), "replace", "a word that has been found among the circuits");
  assert.equal(stepFor(word(2), chat, chat), "replace", "closing isn't a step");
  assert.equal(stepFor(box, circuits, word(2)), "replace", "nor here");
  assert.equal(stepFor(chat, loom, chat), "replace", "what was closed leaves room for the next step");
  assert.equal(stepFor(chat, { ...chat, dialog: true }, null), "push", "a dialog");
  assert.equal(stepFor({ ...chat, dialog: true }, loom, chat), "replace", "where somebody goes from it takes its place");
  assert.equal(stepFor({ ...loom, over: "chats" }, chat, loom), "replace", "and so with the list of chats");
  assert.equal(stepFor(chat, technical("workbench/"), null), "push", "the Technical view");
  assert.equal(stepFor(technical("workbench/"), technical("lens/"), chat), "push", "a room of it");

  assert.ok(alike(chat, { ...chat, focus: "b" }) && !alike(chat, word(2)) && !alike(chat, loom), "Back passes over a step that shows the same");
  assert.ok(!alike(neuron("L3n1"), neuron("L3n2")) && !alike(technical("lens/"), technical("units/")) && !alike(chat, technical("workbench/")));

  const state = withStep({ drowseConversation: 1 }, { i: 3, stand: chat });
  assert.equal(state.drowseConversation, 1);
  assert.deepEqual([stepOf(state).i, stepOf(null), stepOf({})], [3, null, null]);
  console.log("Back undoes what was opened, one thing at a time");
} finally { await server.close(); }
