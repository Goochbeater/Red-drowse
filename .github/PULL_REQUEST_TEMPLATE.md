## What

<!-- One or two sentences on what changed -->

## Why

<!-- What problem does this solve? Please link issues with "Fixes #N" if applicable -->

## Test plan

- [ ] `npm run check`, `npm run check:hosted` and `npm run test:hosted` pass (from `webui/`)
- [ ] `npm run test:e2e` passes (if it touches a page or a flow)
- [ ] `cargo test --workspace` passes and `crates/drowse-core-wasm/dist` is rebuilt (if it touches `crates/`)
- [ ] `ruff check .` and `pytest -q` pass (if it touches Python)
- [ ] Tried with: <!-- model, browser and GPU -->

## Notes

<!-- Anything reviewers should know: decisions, follow-ups, known limits -->
