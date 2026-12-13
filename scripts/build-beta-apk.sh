#!/bin/sh
# Builds the sideloaded beta APK (docs/beta/README.md). Run on the owner's Mac.
#
# Signing: if ~/.gradle/gradle.properties sets POCKETLEDGER_UPLOAD_STORE_FILE (and the
# password and alias properties), the APK is signed with that key. Without it the script
# stops (D-90), unless BETA_ALLOW_DEBUG_KEY=1 for an emulator-only build. Never commit a keystore or its passwords.
set -eu

cd "$(dirname "$0")/.."

ABI="${BETA_ABI:-arm64-v8a}"

npm run verify
npx expo prebuild --platform android --clean --no-install

if grep -qs '^POCKETLEDGER_UPLOAD_STORE_FILE=' "${GRADLE_USER_HOME:-$HOME/.gradle}/gradle.properties"; then
  echo "Signing with the PocketLedger upload key from gradle.properties."
elif [ "${BETA_ALLOW_DEBUG_KEY:-0}" = "1" ]; then
  echo "WARNING: signing with the debug key. For the emulator only: never send this APK to testers."
else
  echo "ERROR: no PocketLedger upload key in gradle.properties (docs/beta/README.md section 1)." >&2
  echo "Set BETA_ALLOW_DEBUG_KEY=1 only for an emulator build." >&2
  exit 1
fi

(cd android && ./gradlew assembleRelease -PreactNativeArchitectures="$ABI")

VERSION=$(node -p "require('./app.json').expo.version")
OUT="dist/pocketledger-beta-$VERSION-$ABI.apk"
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk "$OUT"

# The release build must not be able to reach the network (plugins/with-release-network-block.js).
AAPT2=$(ls "${ANDROID_HOME:-$HOME/Library/Android/sdk}"/build-tools/*/aapt2 2>/dev/null | tail -n 1 || true)
if [ -n "$AAPT2" ]; then
  if "$AAPT2" dump permissions "$OUT" | grep -q 'android.permission.INTERNET'; then
    echo "ERROR: $OUT declares INTERNET. Do not share it." >&2
    exit 1
  fi
  echo "Checked: no INTERNET permission."
else
  echo "aapt2 not found: check the INTERNET permission by hand before sharing."
fi

# No model ships in the APK (D-179): users import a GGUF file on the phone.
if unzip -l "$OUT" | grep -qi '\.gguf'; then
  echo "ERROR: $OUT carries a .gguf model file. Models are imported on the phone, never bundled." >&2
  exit 1
fi
echo "Checked: no model file inside."

# llama.rn must be the patched source build (D-173): its prebuilt libraries log prompt token ids.
LIBS_DIR=$(mktemp -d)
unzip -q -o "$OUT" 'lib/*/librnllama*.so' -d "$LIBS_DIR"
if ! ls "$LIBS_DIR"/lib/*/librnllama*.so >/dev/null 2>&1; then
  echo "ERROR: $OUT has no llama.rn libraries." >&2
  rm -rf "$LIBS_DIR"
  exit 1
fi
for lib in "$LIBS_DIR"/lib/*/librnllama*.so; do
  if strings "$lib" | grep -q 'prompt_tokens = '; then
    echo "ERROR: $(basename "$lib") still logs prompt tokens: the unpatched prebuilt llama.rn is inside." >&2
    rm -rf "$LIBS_DIR"
    exit 1
  fi
done
rm -rf "$LIBS_DIR"
echo "Checked: llama.rn is the patched build (no prompt logging)."

shasum -a 256 "$OUT"
echo "Built $OUT"
