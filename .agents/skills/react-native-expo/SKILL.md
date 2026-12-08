---
name: react-native-expo
description: Build and maintain PocketLedger's React Native + Expo application, navigation, native development builds, and Android/iOS integrations. Use when changing app setup, screens, navigation, platform configuration, native modules, or Expo dependencies.
---

# React Native + Expo Engineering

## Mission
Implement a maintainable Android/iOS application using the repository's existing Expo and React Native versions. Prefer supported Expo modules and established packages over custom native code.

## Before changing code
1. Inspect `package.json`, lockfile, Expo SDK version, React Native version, app config, router setup, and native directories.
2. Check installed package compatibility with the exact Expo SDK. Do not blindly install the latest version.
3. Determine whether the project uses Continuous Native Generation or committed native projects.
4. Identify whether the requested feature requires a development build. Native modules such as offline speech recognition and native OCR generally do; Expo Go is not an acceptable assumption.
5. Read existing architecture and conventions before introducing new patterns.

## Implementation rules
- Use TypeScript and functional components.
- Use Expo Router if it is already the chosen navigation system.
- Keep screens presentational and thin. Put business logic in domain/services.
- Use platform-specific files only when behavior genuinely differs (`.ios.tsx`, `.android.tsx`).
- Request camera, microphone, and media permissions at the point of use; explain denial and recovery paths.
- Handle app lifecycle, interruptions, backgrounding, and permission revocation for audio/camera workflows.
- Avoid blocking the JS thread with image processing, large parsing operations, or expensive calculations.
- Keep native module integration behind a small adapter interface.
- Do not add a package without checking maintenance, license, platform support, bundle impact, and Expo compatibility.
- Never invent package APIs. Verify the installed version's types and documentation.

## PocketLedger constraints
- The app must work without a network connection for core workflows.
- Do not add a backend, cloud inference, telemetry, or account system.
- Financial writes must go through domain services and repositories.
- Use integer poisha for money; never use floating-point values for currency.
- Voice/OCR results are proposals. Show a review step before saving uncertain data.
- Support Bangla and English UI; voice input must account for Bangla, English, and Banglish.

## Required validation
After changes, run the repository's available:
- TypeScript typecheck
- lint
- unit tests
- Expo config validation
- Android build or native prebuild/build when relevant
- iOS build on macOS/CI when relevant

Report exact commands and outcomes. If a platform cannot be built in the current environment, state that limitation rather than claiming success.

## Definition of done
- No new unverified API usage.
- No regressions to offline operation.
- Loading, empty, error, and permission-denied states exist.
- Both platform behaviors are considered.
- Tests and documentation are updated.
