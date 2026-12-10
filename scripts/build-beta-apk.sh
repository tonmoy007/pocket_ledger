#!/bin/sh
# Builds the sideloaded beta APK (docs/beta/README.md). Run on the owner's Mac.
#
# Signing: if ~/.gradle/gradle.properties sets POCKETLEDGER_UPLOAD_STORE_FILE (and the
# password and alias properties), the APK is signed with that key; otherwise with the
# Expo debug key, and the script says so. Never commit a keystore or its passwords.
set -eu

cd "$(dirname "$0")/.."

ABI="${BETA_ABI:-arm64-v8a}"

npm run verify
npx expo prebuild --platform android --clean --no-install

if grep -qs '^POCKETLEDGER_UPLOAD_STORE_FILE=' "${GRADLE_USER_HOME:-$HOME/.gradle}/gradle.properties"; then
  echo "Signing with the PocketLedger upload key from gradle.properties."
else
  echo "WARNING: no PocketLedger upload key set; signing with the debug key."
  echo "Testers will have to uninstall (and lose their data) to move to a build signed with the real key."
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

shasum -a 256 "$OUT"
echo "Built $OUT"
