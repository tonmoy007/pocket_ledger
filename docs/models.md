# On-demand local models (LLM)

**Status:** planned 2026-12-10, nothing built. The owner asked for on-demand model activation (D-36) and chose to keep the offline promise (D-35): the app never downloads a model itself. Text-to-speech was considered and dropped by the owner (D-37).

## What it adds

Settings → **AI models**: one card per capability (local assistant / LLM; voice entry / speech to text when M2 lands). Each has a switch, off by default. With every switch off the app behaves exactly as today (AGENTS.md invariant 8).

## Providers

| Capability | Interface | Providers, in order of preference |
|---|---|---|
| LLM | `LocalLanguageModel` (`src/ai/llm`) | 1. Built-in: Gemini Nano through the ML Kit GenAI APIs (Android system service AICore; recent flagship phones; runs offline; Bangla support not stated). Apple's on-device Foundation Models on iOS (`@react-native-ai/apple`, in preview; Bangla not listed). 2. Installed: llama.rn with a GGUF file from the catalog |
| Speech to text | `SpeechRecognizer` (`src/ai/speech`) | whisper.rn (M2) |
| Category suggestions | `CategorySuggester` (`src/ai/category`) | Pure TypeScript from the user's entries, always on, no file |

A built-in model is used only if it handles the language in use; otherwise an installed model; otherwise the feature stays off. LM Link (LM Studio on another computer over Tailscale) is not planned: it needs the network.

## Catalog

Installed models come only from a catalog compiled into the app (`src/ai/models/catalog.ts`): id, capability, provider, official page link, file name, exact size, SHA-256, minimum RAM, minimum free storage, expected peak memory, licence, languages. The app never accepts a model, name or URL that is not in the catalog.

First candidate, to be measured in the spike: Qwen3 0.6B Q4_K_M (about 484 MB, Apache-2.0). A 1B-class model as a heavier option for phones with 6 GB of RAM or more.

## Install flow

1. Device check before any file: total RAM, free storage, CPU architecture, OS version against the catalog minimums. "Too heavy" disables Install and says why.
2. Get the file: "Open download page" hands the official link to the phone's browser, which downloads it. The app itself makes no request and keeps no `INTERNET` permission. Then "Choose downloaded file" opens the document picker.
3. Verify size, then SHA-256 while copying into private app storage. A mismatch deletes the copy and says the file is not the expected one.
4. Comparison card: model size against free storage before and after, peak memory against the phone's RAM, estimated speed, a battery note, licence, languages, and what turns on.
5. The user taps **Install**. Nothing is copied or loaded before that.
6. A 10-second check loads the model and runs one short prompt: load time, tokens per second and peak memory are stored and shown. A failure leaves it installed but off.
7. Activate: the model loads on first use and unloads in the background or after 2 minutes idle. One active model per capability. **Remove** asks first and frees the storage at once.

Built-in models skip steps 2, 3, 5 and 6's install, but keep the switch and the device check.

## Data

- `settings`: one switch per capability and the active model id.
- New table `installed_models`: id (catalog id), path, size, sha256, measured load ms, tokens per second, peak memory, installed at.
- Model files are never in backups or CSV exports. After a restore the user installs models again.

## Rules kept

- Model output is a candidate: Zod validation, user confirmation, then the service writes (invariant 3). No SQL from a model (invariant 4).
- No prompt, answer, amount or payee is logged (invariant 10).
- Nothing is bundled, so the 200 MB store size target is untouched.

## First uses of the LLM

Every answer is a candidate the user confirms: name and icon ideas for a new category; reading a messy note into a draft entry; typed questions in Ask Your Money (M4), which still computes every figure with reviewed SQL.

## Build order

1. Spike on a physical Android phone: llama.rn with Qwen3 0.6B, and Gemini Nano where the phone has it. Measure load time, speed, peak memory and Bangla quality.
2. Catalog, device check, import with checksum, `installed_models`, the AI models screen with comparison and confirmation.
3. LLM provider and its first use, behind the switch.

New dependencies (each needs the checks in AGENTS.md §4 and an entry in `docs/dependencies.md`): `llama.rn`, `expo-device`, `expo-document-picker`; the ML Kit GenAI binding once the spike confirms it.

## Open question

- Lowest phone for the LLM: 4 GB or 6 GB of RAM? The spike's measurements decide the default.
