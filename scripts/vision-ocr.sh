#!/bin/sh
# Reads photos on a Mac with the recognizer the iOS app uses, and prints the result as JSON.
# Usage: sh scripts/vision-ocr.sh photo.jpg [more.jpg ...]
# The Mac's own Vision version is used, so an iPhone can read a photo slightly differently.
set -eu
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/node_modules/.cache/vision-ocr"
mkdir -p "$OUT"
xcrun swiftc -O "$ROOT/modules/receipt-text/ios/ReceiptTextRecognizer.swift" "$ROOT/scripts/vision-ocr/main.swift" -o "$OUT/vision-ocr" >&2
"$OUT/vision-ocr" "$@"
