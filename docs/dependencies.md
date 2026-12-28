# Dependency inventory

Resolved versions from `package-lock.json` (2026-12-08). Update this file whenever a dependency is added, removed, or upgraded.

## Runtime

| Package | Version | License | Purpose | Native |
|---|---|---|---|---|
| expo | 58.1.1 | MIT | SDK / runtime | ✓ |
| react | 19.3.0 | MIT | UI | |
| react-native | 0.88.1 | MIT | Mobile framework | ✓ |
| expo-router | 58.0.34 | MIT | File-based navigation | ✓ |
| react-native-paper | 5.15.5 | MIT | MD3 UI components | |
| @expo/vector-icons | 15.1.1 | MIT | MaterialCommunityIcons for Paper/tabs | |
| zustand | 5.1.0 | MIT | UI state | |
| zod | 4.6.7 | MIT | Runtime validation | |
| expo-sqlite | 58.0.18 | MIT | SQLite + SQLCipher | ✓ |
| expo-secure-store | 58.0.3 | MIT | Database key storage | ✓ |
| expo-crypto | 58.0.9 | MIT | Random key bytes, UUIDs | ✓ |
| expo-file-system | 58.0.16 | MIT | DB header check; receipt photos in private storage; backup and CSV files in the cache; picking a backup to restore (`File.pickFileAsync`, D-72); later models | ✓ |
| expo-sharing | 58.0.24 | MIT | Hands a backup or CSV file to the system share sheet (SRS §16.4, D-72). No permissions; adds a private FileProvider and a `SEND` query on Android. Its share-extension config plugin is not enabled | ✓ |
| expo-clipboard | 58.0.4 | MIT | Paste-a-Message (SRS §23.5.12, D-149): one read when the user presses Paste. No permissions; adds a private FileProvider on Android. Installed with `npm install` because `npx expo install` could not reach api.expo.dev from the cloud container; the version is the SDK 58 one | ✓ |
| expo-localization | 58.0.5 | MIT | Device language/calendar | ✓ |
| expo-audio | 58.0.12 | MIT | Microphone capture (M2) | ✓ |
| expo-camera | 58.0.14 | MIT | Receipt capture, several photos per receipt | ✓ |
| expo-image-picker | 58.0.10 | MIT | Choosing receipt photos from the gallery (system photo picker on Android 13+) | ✓ |
| expo-image-manipulator | 58.0.16 | MIT | Upright, resized JPEG before OCR | ✓ |
| expo-haptics | 58.0.8 | MIT | Short vibrations in the live scan (D-65). Adds the normal `VIBRATE` permission | ✓ |
| expo-sensors | 58.0.5 | MIT | Gyroscope for the steadiness gate (D-65). `motionPermission: false`; `ACTIVITY_RECOGNITION` blocked in `app.json` | ✓ |
| llama.rn | 0.13.0 (pinned) | MIT | On-device model runtime (llama.cpp b13151) for a GGUF model the user imports (D-169, D-178). New Architecture only. CPU only: `enableOpenCLAndHexagon: false`, `enableEntitlements: false` in `app.json`. Built from source on Android (`rnllamaBuildFromSource`, set by `plugins/with-llama-rn.js`) with `patches/llama.rn+0.13.0.patch`, because its prebuilt libraries log prompt token ids (D-173); its `postinstall` still downloads the prebuilt `jniLibs` / iOS xcframework from the matching GitHub release (checked by SHA-256), which the Android build then leaves out. No permissions. Adds about 25 MB of native libraries per ABI | ✓ (llama.cpp) |
| expo-device | 58.0.5 | MIT | Total RAM for the model's device check and governor (D-169). No permissions | ✓ |
| expo-battery | 58.0.4 | MIT | Battery level, charging and Battery Saver for the governor's cut-off (D-131, D-169). No permissions | ✓ |
| @react-native-community/datetimepicker | 9.2.1 | MIT | Receipt date picker in the review (D-66) | ✓ |
| @shopify/flash-list | 2.3.3 | MIT | Recycling list for the entries feed (D-165). JS only on the New Architecture, no permissions. Installed with `npm install` at the SDK 58 range (`~2.3.2`) because `npx expo install` could not reach api.expo.dev from the cloud container | |
| react-native-svg | 15.16.0 | MIT | Waves and background pattern of Home's money card (D-176, D-177). New Architecture, no permissions. Installed with `npm install` at the SDK 58 version because `npx expo install` could not reach api.expo.dev from the cloud container | ✓ |
| expo-asset | 58.0.21 | MIT | Required peer of expo-audio | ✓ |
| whisper.rn | 0.7.4 | MIT | Offline speech-to-text (M2) | ✓ (whisper.cpp) |
| @react-native-ml-kit/text-recognition | 2.0.0 | MIT (wrapper) | Receipt OCR (M3) | ✓ |
| expo-widgets | 58.0.35 | MIT | iPhone home screen widgets (D-267). iOS only: `enableAndroid: false`, and left out of Android autolinking in `package.json`. Adds an app group and a widget extension, no permission or network use; its push notification option stays off | ✓ |
| @expo/ui | 58.2.1 | MIT | SwiftUI views the iPhone widgets are written with. iOS only: also left out of Android autolinking, and `metro.config.js` resolves it to an empty module there | ✓ |
| expo-dev-client | 58.0.22 | MIT | Development builds | ✓ |
| expo-constants, expo-linking, expo-font, expo-splash-screen, expo-status-bar, expo-system-ui | 58.x | MIT | Expo Router / app shell | ✓ |
| react-native-screens 4.30.1, react-native-safe-area-context 5.11.1, react-native-gesture-handler 3.3.0, react-native-reanimated 4.7.1, react-native-worklets 0.13.0 | — | MIT | Navigation primitives | ✓ |

## Development

| Package | Version | License |
|---|---|---|
| typescript | 6.0.3 | Apache-2.0 |
| jest | 30.5.2 | MIT |
| jest-expo | 58.0.16 | MIT |
| @types/jest | 30.0.0 | MIT |
| @types/node | 26.6.11 | MIT |
| @types/react | 19.3.3 | MIT |
| eslint | 9.39.5 | MIT |
| eslint-config-expo | 58.0.4 | MIT |
| patch-package | 8.0.1 | MIT |

## Bundled native components and models (non-npm licenses)

| Component | Pulled in by | License | Notes |
|---|---|---|---|
| SQLCipher (community) | expo-sqlite (`useSQLCipher`) | BSD-style (Zetetic) | Attribution required in app notices. |
| whisper.cpp / ggml | whisper.rn | MIT | |
| llama.cpp / ggml | llama.rn | MIT | |
| Whisper model weights | to be selected in M0 spike | MIT (OpenAI) | Size/language benchmark pending. |
| Google ML Kit Text Recognition v2 | @react-native-ml-kit/text-recognition | Google ML Kit Terms (proprietary) | Latin used for receipts; Devanagari also bundled for the M0-S Bengali check. Chinese, Japanese and Korean removed by the patch (D-63). Sends usage analytics to Google; see "ML Kit telemetry" below. |

## Local native modules

`modules/pocket-widgets` (D-198): the Android home screen widgets, our own Kotlin, found by Expo autolinking. It adds no library, permission or network use to the app. Its tests use JUnit 4.13.2 (EPL-1.0) and Robolectric 4.18.1 (MIT), which Gradle fetches only for `:pocket-widgets:testDebugUnitTest` and which are not in the app. The icons in its `res/drawable` are drawn from the installed MaterialCommunityIcons font by `scripts/build-widget-icons.py` (needs Python `fonttools`); run it again when a category icon is added.

`modules/pocket-files` (D-241): "Save to phone" for backups and CSV files, our own Kotlin, Android only. It opens Android's own "save as" screen (`ACTION_CREATE_DOCUMENT`) and copies one file from the app's cache to the place the user chose. It adds no library, permission or network use. Tests: `:pocket-files:testDebugUnitTest`, with the same two test libraries.

`modules/receipt-text` (D-243): receipt reading on iOS, our own Swift, iOS only. It uses Apple's Vision framework, which is part of iOS, and adds no library, model, permission or network use. `sh scripts/vision-ocr.sh photo.jpg` runs the same recognizer on a Mac and prints what it read; the fixture `tests/fixtures/ocr/vision-green-basket-3-photos.json` was made with it.

## Tooling outside npm

| Tool | Version | License | Use |
|---|---|---|---|
| Maestro CLI | 2.13.0 | Apache-2.0 | `npm run e2e:smoke`. Installed per machine in `~/.maestro`. The script sets `MAESTRO_CLI_NO_ANALYTICS=true` |
| Android SDK CMake | 3.22.1 | BSD-3-Clause | Native builds |

Local config plugins:

- `plugins/with-release-network-block.js` removes `INTERNET` from the Android release manifest.
- `plugins/with-no-document-scanner.js` sets `expo.camera.document-scanner-enabled=false`. Without it `expo-camera` 58 links `play-services-mlkit-document-scanner`, which downloads its UI and models through Google Play services (D-63).
- `plugins/with-scan-shortcut.js` adds the Android launcher shortcut "Scan receipt" (D-64).
- `plugins/with-widget-signing.js` lets Xcode register the app group of the iPhone widgets (D-268). It must stand before `expo-widgets` in `app.json`.

### Permission options in `app.json`

In the `expo-image-picker` plugin, `cameraPermission: false` or `microphonePermission: false` does not just leave a permission out: it adds a manifest rule that **removes** `CAMERA` or `RECORD_AUDIO` from the whole app, including for `expo-camera` and `expo-audio`. That happened once here and silently disabled the camera. The three plugins therefore all get the same explanation strings, and `tests/unit/app-config.test.ts` fails if any of them is set to `false`.

`patch-package` runs on `postinstall` and applies `patches/@react-native-ml-kit+text-recognition+2.0.0.patch` (D-63). Upgrading the ML Kit wrapper means redoing the patch; `tests/unit/app-config.test.ts` fails if the patch is not applied.

`patches/expo-camera+58.0.14.patch` (2026-12-27, iOS only, D-249) asks for a photo on the camera's session queue, so it can no longer collide with a change of picture size or a start or stop, and reports a cut-off capture as failed instead of leaving the camera refusing every later photo. `package.json` builds `expo-camera` from source on iOS (`expo.autolinking.ios.buildFromSource`), because the ready-made framework would leave the patch out. `tests/unit/app-config.test.ts` fails if either is missing. Upgrading `expo-camera` means redoing it.

`patches/react-native-paper+5.15.5.patch` (2026-12-21) gives `Button`, `Chip` (and its close icon) and `SegmentedButtonItem` a default `hitSlop` so their touch targets reach 48 dp when the caller passes none. `tests/unit/touch-targets.test.ts` fails if the patch or the patched sources are missing. Upgrading Paper means redoing it.

Session 8: `expo-clipboard` added (D-149).

2026-12-12: `llama.rn` 0.13.0 (patched, built from source, D-173), `expo-device` and `expo-battery` added for the bundled model (D-166 to D-169). llama.cpp's ggml is now in the APK twice, once in `whisper.rn` and once in `llama.rn`; each loads its own library.

Backup and CSV (M1, session 1): `expo-sharing` added. `expo-document-picker` is not needed, because expo-file-system 58 has its own file picker (D-72).

Planned later, not installed, each needing the checks in AGENTS.md §4 first:

- The ML Kit GenAI binding once its spike passes (`docs/models.md`). `llama.rn` and `expo-device` were added on 2026-12-12.
- A local notification library for the habit loop (SRS §23.7). Not decided: until it is, the loop uses in-app cards only. Check that it adds no network code path or `INTERNET` permission to the release build, and what it needs for `POST_NOTIFICATIONS` and alarms.

## ML Kit telemetry

Checked on 2026-12-08 against Google's own pages ([Android](https://developers.google.com/ml-kit/android-data-disclosure), [iOS](https://developers.google.com/ml-kit/ios-data-disclosure)):

- Every ML Kit feature, including bundled text recognition, collects device information, the app's package name or bundle ID and version, a per-installation identifier, performance metrics, API configuration (such as image format and resolution), event types and error codes, "for diagnostics and usage analytics", sent over HTTPS.
- The pages do not list receipt text or images among the collected data.
- Neither page documents a way to turn this off. Whether one exists was not established.

Consequences (SRS §3, constraints 9 and 11):

- **Android:** release builds have no `INTERNET` permission, so code inside the app cannot open a connection. Observed on an emulator on 2026-12-08 with the release build: recognition works; ML Kit queues `FIREBASE_ML_SDK` events in the app's storage and schedules an upload to `https://firebaselogging.googleapis.com/v0cc/log/batch`; the upload fails with `SecurityException: Permission denied (missing INTERNET permission?)`. Still to check on a physical phone with Google Play services (M0-S).
- **iOS:** there is no such permission. `react-native.config.js` keeps ML Kit out of the iOS app altogether, so it is not linked and cannot send anything. iOS reads receipts with Apple Vision instead (D-243).
- The wrapper linked the Chinese, Devanagari, Japanese and Korean recognizers, about 16 MB per ABI in all. Since 2026-12-09 a patch removes Chinese, Japanese and Korean (D-63); the size saved is still to be measured on a native build.

## Security advisories

`npm audit` on 2026-12-08: **22 moderate, 0 high, 0 critical.**

| Advisories | Package | Reached through | In the shipped app? |
|---|---|---|---|
| GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g | `glob` ≤ 14.0.5 | Jest's coverage tooling (`test-exclude`, `babel-plugin-istanbul`) | No. Development dependency |
| GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 | `minimatch` 7.0.0 – 11.0.7 | The same Jest chain, and `expo` → `@expo/fingerprint` | No. Jest is development-only; `@expo/fingerprint` runs at build time on the developer's machine |

- The 22 findings are these five advisories counted once per dependent package. `npm audit --omit=dev` leaves 3 (`expo`, `@expo/fingerprint`, `minimatch`).
- All five are about file-matching patterns (denial of service, patterns matching more or less than intended). The patterns come from this repository's own configuration, not from app users.
- `npm audit fix` changes nothing. `npm audit fix --force` would downgrade `expo` to 52, `jest-expo` to 56 and `jest` to 30.4.2, which is not acceptable.
- **Decision:** accepted for now. Re-run `npm audit` after every Expo SDK patch upgrade and before each release. A high or critical finding, or anything that reaches the app bundle, blocks the release.

## Risk notes

- `expo-doctor`: `@react-native-ml-kit/text-recognition` is flagged *untested on the New Architecture* (last release 2025-09-01). Must be proven in the M0 native spike on both platforms; OCR is behind an adapter so the engine can be replaced.
- `whisper.rn` 0.7.4 predates Expo SDK 58 / RN 0.88; 0.8.0-rc.4 is the fallback candidate. Fallback for both: Expo SDK 57 (RN 0.86.3).

2026-12-13: no dependency added or removed. The model is no longer bundled (D-179); `expo-file-system`'s picker, file handles and native SHA-256 digest import a GGUF the user picks (D-178).

2026-12-29: no package added. `assets/item-pictures/` holds artwork from Microsoft Fluent Emoji (flat, MIT; licence next to the sources) and 24 drawings made for the app (D-296). `scripts/render-item-pictures.mjs` renders the SVG sources to PNG; it is not part of the build.
