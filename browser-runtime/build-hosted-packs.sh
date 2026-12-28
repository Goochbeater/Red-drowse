#!/bin/bash
# Build, assemble and check one hosted model's lens, units and core-statistics packs
# (README.md, "Lens, units and core packs").  Nothing is published.
#
# Usage:  build-hosted-packs.sh MODEL_ID MODEL_DIR OUTPUT_DIR [LENS_DIR]
#         MODEL_DIR   the converted model the browser runs, checked against the runtime lock
#         LENS_DIR    fit_lens.py's output for it (KINDS=core needs none)
# Env:    KINDS         jlens,slens,units,core
#         CORE_PACK     a published core pack: new lens and units packs bind it, and no core is built
#         PY            python with torch, transformers, relp-lm, rslens and safetensors (python3)
#         DEVICE        cpu (default) | mps | cuda: where lens and unit arithmetic runs
#         MODEL_CODE    MODULE or MODULE:FUNCTION that registers an architecture transformers does not ship
#         RUNTIME_LOCK  browser-runtime/runtime-lock.json
# Exit:   0 when every pack built and validated.
set -euo pipefail
USAGE="usage: build-hosted-packs.sh MODEL_ID MODEL_DIR OUTPUT_DIR [LENS_DIR]"
ID="${1:?$USAGE}" MODEL="${2:?$USAGE}" OUT="${3:?$USAGE}" LENS="${4:-}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS="$HERE/../webui/scripts"
LOCK="${RUNTIME_LOCK:-$HERE/runtime-lock.json}"
if [ -n "${CORE_PACK:-}" ]; then KINDS="${KINDS:-jlens,slens,units}"; else KINDS="${KINDS:-jlens,slens,units,core}"; fi
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
node "$SCRIPTS/hosted-pack-inputs.mjs" "$ID" "$MODEL" "$STAGE/inputs.json" --runtime-lock "$LOCK"
"${PY:-python3}" "$HERE/build_hosted_packs.py" "$MODEL" --inputs "$STAGE/inputs.json" ${LENS:+--lens "$LENS"} \
  ${CORE_PACK:+--core-pack "$CORE_PACK"} ${MODEL_CODE:+--model-code "$MODEL_CODE"} --output "$OUT" --kinds "$KINDS" --device "${DEVICE:-cpu}" > /dev/null
cp "$STAGE/inputs.json" "$OUT/inputs.json"
# (The lock has no digest of a model that is not published yet: its files' own is given.)
WEIGHTS="$(node -p 'JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).runtimeIdentity.weightsSha256' "$OUT/inputs.json")"
for KIND in jlens slens units; do
  [ ! -d "$OUT/$KIND" ] || node "$SCRIPTS/assemble-hosted-pack.mjs" "$OUT/$KIND" > /dev/null
done
for KIND in jlens slens units; do
  [ -d "$OUT/$KIND" ] || continue
  WITH=()
  # A units pack reads through the R and S packs it binds.
  [ "$KIND" != units ] || WITH=(--with "$OUT/jlens" --with "$OUT/slens" --core-statistics "${CORE_PACK:-$OUT/core}")
  node "$SCRIPTS/validate-hosted-instrument-pack.mjs" "$ID" "$KIND" "$OUT/$KIND" ${WITH[@]+"${WITH[@]}"} \
    --runtime-lock "$LOCK" --weights-sha256 "$WEIGHTS" > "$OUT/$KIND.validation.json"
done
node "$SCRIPTS/hosted-pack-sizes.mjs" "$OUT" "$ID" --runtime-lock "$LOCK" --weights-sha256 "$WEIGHTS" | tee "$OUT/sizes.json"
echo "[$ID] done: $OUT"
