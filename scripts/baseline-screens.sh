#!/bin/sh
# P0 screen review (docs/milestones/product-evolution-baseline.md): seeds a small ledger, then
# captures every main screen in English, in Bangla, and in Bangla at 130% font size.
#
# Needs: an emulator or device with a release build installed, and Maestro on PATH.
# Clears the app's data. Leaves the app in English at 100% font size.
# Usage: sh scripts/baseline-screens.sh [output directory, default dist/baseline-screens]
set -eu

cd "$(dirname "$0")/.."
OUT="${1:-dist/baseline-screens}"
export MAESTRO_CLI_NO_ANALYTICS=true MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true

latest() { ls -td "$HOME"/.maestro/tests/*/ | head -n 1; }
collect() {
  mkdir -p "$OUT/$1"
  cp "$(latest)"baseline-tour/takeScreenshot/*.png "$OUT/$1/"
}

trap 'adb shell settings put system font_scale 1.0' EXIT

maestro test .maestro/baseline-seed.yaml

maestro test -e PREFIX=en .maestro/baseline-tour.yaml
collect en

maestro test -e LANGUAGE_LABEL=বাংলা .maestro/baseline-language.yaml
maestro test -e PREFIX=bn .maestro/baseline-tour.yaml
collect bn

adb shell settings put system font_scale 1.3
maestro test -e PREFIX=bn-large .maestro/baseline-tour.yaml
collect bn-large
adb shell settings put system font_scale 1.0

maestro test -e LANGUAGE_LABEL=English .maestro/baseline-language.yaml
echo "Screenshots in $OUT"
