# Architecture

The engine-wide design (extraction, composition, injection, reads, and the
dashboard) is in drowse's [ARCHITECTURE.md](https://github.com/stdlogits/drowse/blob/main/ARCHITECTURE.md)
(installed with the pinned package at `node_modules/@stdlogits/drowse`). This file
covers what the browser edition adds on top of it.

## Hosted browser build

The hosted Svelte entry is isolated from the Python dashboard: it has its own
Vite configuration and public assets and writes only to `webui/dist-hosted`.
It compiles the dashboard source from the drowse package (`@stdlogits/drowse`,
the whole drowse repository at the commit `webui/package.json` pins) as source,
never as a prebundled dependency; the `@runtime-*` aliases in
`webui/vite.hosted.config.ts` select the browser implementations of the runtime
seams.
`HostedController` owns compatibility, catalog, download, storage, and model
lifecycle; the workbench talks through the same `RuntimeClient` contract used by
the HTTP implementation. Browser orchestration is assigned to a dedicated
worker, and the fitting boundary targets a separate Rust/WASM worker so large
tensors do not cross the UI thread.

Hosted authoring covers manifold and template math only. SAE training and
J-lens fitting remain Python/developer-release workflows and are neither
imported by the PWA nor exposed through its worker protocol. The browser downloads,
validates, and activates compatible precomputed SAE, S-lens, R-lens, and neutral unit
statistics packs, serves live R-lens and SAE readouts through GPU-resident matrices,
replays token anatomy (MLP neurons, OV attention neurons on gated models, Q and DeltaNet V
heads, direct attention patterns, and S-early / R-late layer projections), and lazily fetches
Neuron Lens unit labels from `data.neuron-lens.com`. The shared dashboard offers both **Simple**
(Chat, Loom and Neurons; a pressed word opens Instead, Layers, Neurons and Attention; Steer with
dials) and **Technical** (all six rooms, drawers, and WebMCP tools) over one shared state.

QK neurons cannot be read, pushed, silenced or probed in the browser, and neither can experts.
An OV neuron can be probed live but not traced over a finished reply. The published core pack
for Qwen3.5 2B Base has no neutral statistics, so that model's units are unavailable until a new
pack is published.

The way in is the site's own (`webui/src/hosted/ui`). A first visit to `/app` opens the models
page (`HostedApp`), which shows one model that suits the device and lets a message be written
while it downloads (`Arrival`), with the choice of view and graphics and a recorded reply to
read. A returning visitor gets the chats page (`HostedHome`): a field that starts a chat, chats
by day, rename, delete with undo, and backup. `/app?choose=1` opens the models page again.

The runtime lock is `verified`, with pinned runtime artifacts. The model catalog
ships inside the app (`browser-runtime/catalog.json`, imported at build time), so
the deploy is its trust root. The deterministic fixture backend remains limited to
tests and local UI development. Release checks reject an unverified lock, an empty
catalog or one the lock does not describe, and incompatible artifact closures. These release checks do
not certify numerical accuracy across every model, device, or prompt; model-specific
validation evidence remains separate. No hosted path may substitute cloud inference
or CPU-only inference when
WebGPU, the pinned melatonin engine, verified artifacts, or a compatible device
is unavailable.

`/daughter` is the one page outside that rule. Daughter is a character-level model of
639 thousand numbers, small enough that the CPU writes a character in under a tenth of
a millisecond, and melatonin has no kernels for its architecture (heads with a learned
decay, neurons without gates, a head that copies). So the page
(`webui/src/hosted/daughter`) has its own engine, in WebAssembly and in a worker. It is
not a fallback: it never loads a Drowse model or stands in for one, and it shares
neither the runtime, the worker protocol nor the artifact store. Its weights and the
small translators between its Chinese and English are hashed assets of the build, fetched
when the page is opened; the translators run on the CPU as well. A larger translator is
optional and does need WebGPU: Hy-MT2-1.8B, which a visitor can ask for in the page's
settings. It runs on melatonin in a worker of its own, from one pinned file whose size
and SHA-256 are checked, kept in an OPFS folder of its own (`daughter/`).
`webui/scripts/daughter/README.md` says where each file comes from.

The model runs on melatonin, Standard Logits' WebGPU engine, which the worker
imports lazily with the first model load. Drowse validates each model's files
against the bundled catalog and the runtime lock (the file layout drowse's
`modelFiles.ts` names: an f16 safetensors checkpoint or a q4f32_1 MLC-format
repository, its tokenizer and configuration, their digests and sizes)
before melatonin reads those verified OPFS `File` objects directly; it cannot
populate a second persistent cache or request an unknown URL. A lost device or
an uncaptured out-of-memory error reaches the worker through melatonin's
`onDeviceLost`/`onOutOfMemory`, which reloads on a fresh device or records the
memory refusal. Release builds require the exact engine the lock pins
(melatonin's version and wasm digest, drowse-core's) and immutable production
artifacts.

The browser owns a transport-neutral parser for the complete Python steering
syntax, including projections, ablations, manifold positions, phase windows,
probe gates, SAE selectors, and J-lens selectors. Python and TypeScript consume
the same accept/reject fixture. Parsing does not imply execution support: the
session's core pack compiler resolves each expression's atoms and drowse-core
composes them (native `SteeringComposer.compose`) into a melatonin hook program
(`melatonin-hook-program-v1`): affine and curved steering, residual probe gates
and unit gates, ablations and phase windows. The worker validates the model
identity, context binding and required instrument packs before a program is
installed; unsupported or incompatible combinations fail before generation. Production downloads require
the verified runtime lock and the catalog's immutable model closure: files come
only from Hugging Face (and the CDN it redirects to) at the catalog's revisions,
and each is checked against its catalog digest.
