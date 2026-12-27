# Pocket Ledger

Offline-first, local-only personal expense tracker for Android and iOS with Bangla / English / Banglish voice entry, receipt scanning, and Spending Memory insights. The Money Habit Loop, built in phases from just before the first Android release, adds small weekly money habits: one safe-to-spend number for today, a weekly cash count, salary-day pots and bill reminders with one-tap Paid. Product requirements live in [`srs.md`](./srs.md) (v1.5).

> **Status:** foundation done on Android (iOS build pending). The receipt scanner, including long receipts taken as several photos, is built on Android for English receipts and not yet tested on real receipts. Manual entry, the transaction list, detail with edit, delete and undo, the Home dashboard with opening balance, and category management with on-device suggestions are built. Encrypted backup and restore, CSV export, and weekly, monthly and yearly reports are built and tested off-device, not yet on a phone. Not built yet: voice, Spending Memory, the habit loop and the optional local LLM. See [`docs/plan.md`](./docs/plan.md) and [`docs/milestones/`](./docs/milestones/).

## Principles

- All financial data stays on the device. No backend, accounts, cloud sync, telemetry, or external AI APIs. Android release builds declare no network permission.
- Money is stored as integer poisha (`amount_minor`). No floating-point money arithmetic.
- Speech, OCR and any model produce *candidates*; nothing is saved without validation and user confirmation. Models are optional and off by default; every feature works without one.
- Habits without shame: no streaks, badges, peer comparison or red low-balance numbers. The app never reads SMS or contacts and never sends anything.
- The ledger database is encrypted with SQLCipher. The app fails closed rather than falling back to plaintext.

## Stack

Expo SDK 58 (React Native 0.88, React 19.3) · TypeScript 6 · Expo Router · React Native Paper (MD3) · Zustand · Zod · expo-sqlite + SQLCipher · expo-secure-store · expo-camera · expo-image-picker · expo-image-manipulator · ML Kit text recognition · whisper.rn · Jest · Maestro.

Full inventory with versions and licenses: [`docs/dependencies.md`](./docs/dependencies.md).

## Prerequisites

| Tool | Version | Notes |
|---|---|---|
| Node.js | 24.x | npm is the package manager (commit `package-lock.json`) |
| JDK | 17 | `JAVA_HOME` must point to it for Android builds |
| Android SDK | API 36+, NDK auto-installed by Gradle | `ANDROID_HOME` must be set |
| Android SDK CMake | 3.22.1 (`sdkmanager "cmake;3.22.1"`) | CMake ≥ 4 rejects `expo-sqlite`'s `cmake_minimum_required(3.4.1)`; make sure no other `cmake` earlier on `PATH` shadows it |
| Xcode + CocoaPods | as required by Expo SDK 58 | iOS builds run on macOS only |
| Maestro CLI | 2.x (needs Java 17+) | Only for the `npm run e2e:*` flows |

Expo Go is **not** supported: SQLCipher, whisper.rn, and ML Kit require a development build.

```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME=$HOME/Android/Sdk   # adjust to your SDK path
```

## Getting started

```bash
npm ci
npm run verify          # typecheck + lint + tests

# Android (Linux/macOS/Windows) — physical device over USB or emulator
npx expo prebuild --platform android
npm run android         # expo run:android

# iOS (macOS only)
npx expo prebuild --platform ios
npm run ios             # expo run:ios --device for a physical iPhone

npm start               # Metro for an installed dev build
```

### Release build and smoke test (Android)

```bash
npx expo prebuild --platform android
(cd android && ./gradlew assembleRelease)        # signed with the debug keystore until release signing is set up
adb install -r android/app/build/outputs/apk/release/app-release.apk
npm run e2e:smoke
```

The release build has no `INTERNET` permission, so it cannot reach the network at all. Debug builds can (they load JavaScript from Metro); never use one to check privacy behaviour.

`android/` and `ios/` are generated (Continuous Native Generation) and git-ignored. Change native configuration through `app.json` / config plugins, then re-run `prebuild`.

## Scripts

| Script | Purpose |
|---|---|
| `npm run typecheck` | `tsc` for app code and tests |
| `npm run lint` | ESLint (`eslint-config-expo`) |
| `npm test` | Jest unit + integration tests |
| `npm run verify` | All of the above |
| `npm run doctor` | `expo-doctor` dependency checks |
| `npm run e2e:smoke` | Maestro smoke flow against an installed **release** build |
| `npm run e2e:receipt` | Maestro: pushes three test photos of one long receipt, scans, saves and checks the list (Android 13+, clears app data) |
| `npm run e2e:camera` | Maestro: receipt camera without a receipt (live scan start, pause, manual capture and back), with screenshots |
| `npm run e2e:entry` | Maestro: manual expense and income entry, validation, quick amounts, duplicate warning, discard question (clears app data) |
| `npm run e2e:list` | Maestro: transaction list search, type, category and period filters with totals, then 33 entries paged to the end (clears app data, a few minutes) |
| `npm run e2e:home` | Maestro: Home shows Net, then Balance after an opening balance is set; today's spending, week/month switch, hiding amounts, categories (clears app data) |
| `npm run e2e:detail` | Maestro: open an entry, edit and undo, delete and undo (not yet run on a device) |
| `npm run e2e:categories` | Maestro: category management and the quick picker (not yet run on a device) |
| `npm run e2e:baseline` | P0 screen review: seeds a small ledger, then captures 27 screens in English, Bangla and Bangla at 130% into `dist/baseline-screens/` (clears app data, about 10 minutes) |

On a development build, Settings → Developer tools → "Add 150 sample entries" fills the ledger with made-up entries for trying the list.

Integration tests execute the real schema and SQL against Node's built-in SQLite (`node:sqlite`) through the same `SqlExecutor` port used on device.

## Project layout

```text
app/                 Expo Router routes (thin; delegate to src/features)
src/
  ai/receipt/        Device adapters: OCR (ML Kit), image preparation
  ai/category/       On-device category suggester (payee memory, word model, keywords; no model file)
  components/        Shared UI (state views, placeholders)
  db/                SQLite executor port, encryption, migrations, seed, repositories
  dev/               Development-build helpers (sample ledger entries)
  domain/            Business types and rules: money, dates, receipts (rows, stitch, parse, reconcile, scan session), transactions (manual entry, list queries), ...
  features/          Screen implementations per feature
  localization/      en / bn dictionaries and translate()
  services/          Application services (write-then-update-store)
  stores/            Zustand UI state
  theme/             Paper + navigation themes
  utils/             Clock and small helpers
tests/
  unit/              Pure logic
  integration/       SQLite schema, migrations, repositories, receipt and manual-entry saving, list paging and filters
  fixtures/          Synthetic receipt photos and the OCR text read from them
scripts/             Test-receipt generator and device push script
docs/                Architecture, database, dependencies, milestone reports
```

## Documentation

- [AGENTS.md](./AGENTS.md) — rules and skill routing for coding agents
- [Plan and decision log](./docs/plan.md)
- [Architecture](./docs/architecture.md)
- [Database](./docs/database.md)
- [Dependencies](./docs/dependencies.md)
- [On-device models and AI rules](./docs/models.md)
- [M0 report](./docs/milestones/m0.md)
- [M3 receipt scanner report](./docs/milestones/m3.md)
