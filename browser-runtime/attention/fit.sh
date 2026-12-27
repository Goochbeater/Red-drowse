#!/bin/bash
# fit.sh MODEL_ID [fit.py's options]: a model's attention pack, from its published weights to a directory that can be
# published ($ATTENTION_HOME/web/MODEL_ID). Python needs torch, safetensors, transformers, datasets and melatonin.
set -euo pipefail
cd "$(dirname "$0")"
export ATTENTION_HOME=${ATTENTION_HOME:-$HOME/.drowse-attention}
model=$1; shift
python corpus.py
until python fit.py "$model" "$@"; do [ $? -eq 4 ] || exit 1; done
python match.py "$model"
python alike.py "$model"
python pack.py "$model"
rm -r "$ATTENTION_HOME/weights/$model"
node ../../webui/scripts/assemble-hosted-pack.mjs "$ATTENTION_HOME/web/$model"
node ../../webui/scripts/validate-hosted-instrument-pack.mjs "$model" attention "$ATTENTION_HOME/web/$model"
