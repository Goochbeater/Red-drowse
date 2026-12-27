# Contributing to Drowse

Bug reports, focused fixes, model support and documentation improvements are all
welcome. For a question or an idea, open an issue or write to
[contact@drowse.ai](mailto:contact@drowse.ai). For anything security-sensitive, read
[SECURITY.md](SECURITY.md) first.

## Set up

You need Node 24. The app, drowse-core's WebAssembly build included, runs from one
install at the root:

```bash
git clone https://github.com/stdlogits/drowse.ai
cd drowse.ai
npm ci
cd webui
npm run dev:hosted        # the app, on a local dev server
```

Rust and Python are only needed for the parts written in them:

- **drowse-core** (`crates/`) takes the Rust toolchain `rust-toolchain.toml` pins, with
  the `wasm32-unknown-unknown` target ([rustup](https://rustup.rs) installs both).
- **The model and pack tools** (`browser-runtime/*.py`) take Python 3.12 and:

  ```bash
  pip install -r browser-runtime/requirements.txt
  ```

## Test

Run what your change touches; CI runs all of it.

```bash
# from webui/
npm run check             # types, shared UI policy, dashboard state, landing, metadata, WebMCP
npm run check:hosted      # the runtime lock, the catalog and the release tools
npm run test:hosted       # runtime tests and a preview build into dist-hosted/
npm run test:e2e          # Playwright, against the dev and preview servers
npm run test:webmcp:native  # WebMCP through a real Chrome

# from the root
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
node --test crates/drowse-core-wasm/tests/*.mjs
ruff check . && pytest -q
```

`npm run check` and the browser tests use Playwright's and Puppeteer's browsers
(`npx playwright install chromium`).

## Changing drowse-core

The app imports the WebAssembly build committed in `crates/drowse-core-wasm/dist/`, so a
change to the Rust needs a rebuild in the same commit:

```bash
scripts/build_core_wasm.sh
```

Then put the new `drowse_core_wasm_bg.wasm` digest in `browser-runtime/runtime-lock.json`
(`engine.drowseCoreWasmSha256`); `npm run check:hosted` compares the two, and CI rebuilds
the module to check that `dist/` came from the sources beside it.

The files in `tests/fixtures/` pin what the core computes: prompt renders, programs,
capture digests, reads. A failure there is a change in behaviour. If you meant it, say so
in the pull request and explain what moves for fits and chats people already have.

## Adding a model

A hosted model needs a melatonin architecture, a converted repository, an entry in the
runtime lock, a core pack and a run on real devices. Start with
[browser-runtime/README.md](browser-runtime/README.md), and open an issue before you
convert anything, so we can check the license and the memory it needs.

## Pull requests

- Keep a change to one thing, and say what it does for someone using Drowse.
- Update [ARCHITECTURE.md](ARCHITECTURE.md), [AGENTS.md](AGENTS.md) or the README next to
  the code when a contract they describe changes.
- For anything that touches generation, steering or readings, name the model, the browser
  and the GPU you tried it on.
- Never commit model weights, activations or a chat of yours.

Contributions are licensed under the repository's [AGPL-3.0-or-later](LICENSE).
