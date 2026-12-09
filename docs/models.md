# On-demand local models (LLM and TTS)

**Status:** planned 2026-12-10, nothing built. Owner asked for it (D-36). How files reach the phone is D-35: option A below is the working assumption until the owner confirms. Full discussion: the "On-demand local models" plan doc linked from the project thread.

## What it adds

Settings → **AI models**: one card per capability (local assistant / LLM, read aloud / TTS, voice entry / speech to text). Each has a switch, off by default. With every switch off the app behaves exactly as today (AGENTS.md invariant 8).

## Providers and catalog

| Capability | Interface | Runtime |
|---|---|---|
| Speech to text | `SpeechRecognizer` (`src/ai/speech`) | whisper.rn (M2) |
| LLM | `LocalLanguageModel` (`src/ai/llm`) | llama.rn, GGUF files |
| Text to speech | `SpeechSynthesizer` (`src/ai/tts`) | the phone's own TTS voice (no file), or a sherpa-onnx VITS voice |

Built-in models need no file and are preferred where they handle the language: Gemini Nano through the ML Kit GenAI APIs (Android system service AICore, recent flagship phones, runs offline; Bangla support not stated), Apple's on-device Foundation Models (iOS, Apple Intelligence devices, via `@react-native-ai/apple`, in preview; Bangla not listed), and the phone's own TTS voice. Order per capability: built-in, else installed, else off.

LM Link (LM Studio on the user's computer over Tailscale) is not planned: it needs the network and a second machine, which conflicts with SRS §2.2.

Models come only from a catalog compiled into the app (`src/ai/models/catalog.ts`): id, capability, provider, official page link, file name, exact size, SHA-256, minimum RAM, minimum free storage, expected peak memory, licence, languages. The app never accepts a model, name or URL that is not in the catalog.

First candidates, to be measured in the spike: Qwen3 0.6B Q4_K_M (about 484 MB, Apache-2.0); one Bangla TTS voice (licence to check: Meta MMS voices are CC-BY-NC).

## Install flow

1. Device check before any file: total RAM, free storage, CPU architecture, OS version against the catalog minimums. "Too heavy" disables Install and says why.
2. Get the file. **Option A (working assumption):** "Open download page" hands the official link to the browser (no `INTERNET` permission needed by the app), then "Choose downloaded file" opens the document picker. Option B (in-app download) needs an SRS change first.
3. Verify size, then SHA-256 while copying into private app storage. A mismatch deletes the copy.
4. Comparison card: model size vs free storage before and after, peak memory vs device RAM, estimated speed, battery note, licence, languages, what turns on.
5. The user taps **Install**. Nothing is copied or loaded before that.
6. A 10-second check loads the model and runs one short prompt or sentence: load time, tokens per second, peak memory are stored and shown. A failure leaves it installed but off.
7. Activate: the model loads on first use and unloads in the background or after 2 minutes idle. One active model per capability.

## Data

- `settings`: one switch per capability and the active model id.
- New table `installed_models`: id (catalog id), path, size, sha256, measured load ms, tokens per second, peak memory, installed at.
- Model files are never in backups or CSV exports. After a restore the user installs models again.

## Rules kept

- Model output is a candidate: Zod validation, user confirmation, then the service writes (invariant 3). No SQL from a model (invariant 4).
- No prompt, answer, amount or payee is logged (invariant 10).
- Nothing is bundled, so the 200 MB store size target is untouched.

## Build order

1. Spike on a physical Android phone: llama.rn with Qwen3 0.6B and one Bangla TTS voice. Measure load, speed, peak memory, Bangla quality.
2. Catalog, device check, import with checksum, `installed_models`, the AI models screen with comparison and confirmation.
3. LLM provider and its first use (category name and icon ideas), behind the switch.
4. TTS provider: phone voice first, then the sherpa-onnx voice.
5. Option B only: an in-app downloader, after the SRS change.

New dependencies (each needs the checks in AGENTS.md §4 and an entry in `docs/dependencies.md`): `llama.rn`, a sherpa-onnx React Native binding, `expo-device`, `expo-document-picker`.

## Open questions for the owner

- D-35: option A, B (in-app download) or C (separate installer app)?
- Is TTS Phase 1 or Phase 1.5?
- Lowest phone for the LLM: 4 GB or 6 GB RAM?
