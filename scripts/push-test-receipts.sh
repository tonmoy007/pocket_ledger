#!/bin/sh
# Copies the synthetic receipt photos to the connected Android device or emulator, for
# `npm run e2e:receipt`. Photos go to Pictures/pocketledger-test; that folder is replaced.
set -eu
DIR="$(cd "$(dirname "$0")/.." && pwd)/tests/fixtures/receipts"
TARGET=/sdcard/Pictures/pocketledger-test

adb shell rm -rf "$TARGET"
adb shell mkdir -p "$TARGET"
# Pushed bottom part first: the picker lists the newest first, and the app must still
# put the parts in top-to-bottom order by itself.
for part in 3 2 1; do
  adb push "$DIR/green-basket-$part.jpg" "$TARGET/" >/dev/null 2>&1
  sleep 1
done
adb shell content call --method scan_volume --uri content://media --arg external_primary >/dev/null
echo "Pushed 3 receipt photos to $TARGET"
