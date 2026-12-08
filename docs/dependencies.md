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
| expo-file-system | 58.0.16 | MIT | DB header check; later receipts/models/backups | ✓ |
| expo-localization | 58.0.5 | MIT | Device language/calendar | ✓ |
| expo-audio | 58.0.12 | MIT | Microphone capture (M2) | ✓ |
| expo-asset | 58.0.21 | MIT | Required peer of expo-audio; bundled model assets | ✓ |
| whisper.rn | 0.7.4 | MIT | Offline speech-to-text (M2) | ✓ (whisper.cpp) |
| @react-native-ml-kit/text-recognition | 2.0.0 | MIT (wrapper) | Receipt OCR (M3) | ✓ |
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

## Bundled native components and models (non-npm licenses)

| Component | Pulled in by | License | Notes |
|---|---|---|---|
| SQLCipher (community) | expo-sqlite (`useSQLCipher`) | BSD-style (Zetetic) | Attribution required in app notices. |
| whisper.cpp / ggml | whisper.rn | MIT | |
| Whisper model weights | to be selected in M0 spike | MIT (OpenAI) | Size/language benchmark pending. |
| Google ML Kit Text Recognition v2 | @react-native-ml-kit/text-recognition | Google ML Kit Terms (proprietary) | Latin script only. **Verify** ML Kit's usage-metrics behaviour against the no-telemetry requirement before M3 ships. |

## Risk notes

- `expo-doctor`: `@react-native-ml-kit/text-recognition` is flagged *untested on the New Architecture* (last release 2025-09-01). Must be proven in the M0 native spike on both platforms; OCR is behind an adapter so the engine can be replaced.
- `whisper.rn` 0.7.4 predates Expo SDK 58 / RN 0.88; 0.8.0-rc.4 is the fallback candidate. Fallback for both: Expo SDK 57 (RN 0.86.3).
