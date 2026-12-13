#!/bin/sh
# Fetches the model the helper accuracy tests run with (D-174, `npm run eval:helpers`) into the
# git-ignored models/ folder on a desktop, checked by SHA-256 (the same hash as TESTED_MODELS in
# src/ai/models/imported-model.ts). Desktop tests only: the app ships no model (D-179) and never
# downloads anything; on the phone a model is imported from a file (Settings › AI on this phone).
set -eu

cd "$(dirname "$0")/.."

FILE="Qwen3.5-0.8B-Q4_0.gguf"
URL="https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/main/$FILE"
SHA256="57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf"

mkdir -p models
if [ ! -f "models/$FILE" ]; then
  echo "Downloading $FILE (563 MB) from Hugging Face (ggml-org)."
  curl -L --fail --progress-bar -o "models/$FILE.part" "$URL"
  mv "models/$FILE.part" "models/$FILE"
fi

ACTUAL=$(shasum -a 256 "models/$FILE" | cut -d ' ' -f 1)
if [ "$ACTUAL" != "$SHA256" ]; then
  echo "ERROR: models/$FILE does not match the expected SHA-256. Deleting it." >&2
  rm -f "models/$FILE"
  exit 1
fi
echo "Checked: models/$FILE matches the expected SHA-256."
