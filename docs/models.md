# On-demand local models (LLM)

**Status:** Qwen3.5 0.8B ships inside the beta APK since 2026-12-12 (D-166 to D-171), off by default, used only by the category suggester (D-167). The import flow below is still the plan for any other model. The owner asked for on-demand model activation (D-36) and chose to keep the offline promise (D-35): the app never downloads a model itself. Text-to-speech was considered and dropped by the owner (D-37).

## Shipped: the bundled model (D-166 to D-174)

| | |
|---|---|
| Model | Qwen3.5 0.8B (official page `huggingface.co/Qwen/Qwen3.5-0.8B`), Apache-2.0 |
| File | `Qwen3.5-0.8B-Q4_0.gguf` from `huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF`, 563,036,064 bytes, SHA-256 `57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf` |
| Catalog | `src/ai/models/catalog.ts` (the only model the app will load) |
| Build | `scripts/fetch-model.sh` puts it in the git-ignored `models/` and checks the hash; `plugins/with-bundled-model.js` stores it uncompressed under `assets/models/`; `npm run beta:apk` stops if it is missing or compressed |
| Runtime | `llama.rn` 0.13.0, CPU only (`src/ai/llm/llama-rn-runtime.ts`), memory-mapped without weight repacking (D-172), context 512, thinking off, greedy, JSON schema output. Built from source with a patch that stops its native logging of prompts (D-173) |
| On the phone | Settings › AI on this phone › On-device model: device check (RAM), a comparison and confirmation, a one-time copy into private storage (`src/ai/llm/expo-model-files.ts`), the 10-second check (`model-check.ts`), Check again, Remove the copy |
| Use | Category suggester only, English and Latin Banglish, only when its rules find nothing (D-167, D-168). Every other helper: rules |
| Lifecycle | `model-session.ts`: loads when the entry or receipt review screen opens, unloads after 2 minutes idle or when the app leaves the foreground; a call made while it loads takes rules; the governor (`governor.ts`) runs before each call |

Measured figures are in `docs/milestones/local-model-qwen.md`.

Accuracy: `npm run eval:build` then `npm run eval:helpers` scores each helper with and without the model on made-up sets (D-174). With "Other" left out of the model's choices, the line labeller (+13.5) and shop reader (+12.5) cleared the D-122 gate of +10 points on made-up sets and the category suggester did not (+5.2, 4 of 15 model suggestions right). Details in the milestone report.

## What it adds

Settings → **AI on this phone** (named "AI models" before 2026-12-10; proposed D-137, which also adds Helpers and Workflows under it, SRS §24): one card per capability (local assistant / LLM; voice entry / speech to text when M2 lands). Each has a switch, off by default. With every switch off the app behaves exactly as today (AGENTS.md invariant 8).

## Providers

| Capability | Interface | Providers, in order of preference |
|---|---|---|
| LLM | `LocalLanguageModel` (`src/ai/llm`) | 1. Built-in: Gemini Nano through the ML Kit GenAI APIs (Android system service AICore; recent flagship phones; runs offline; Bangla support not stated). Apple's on-device Foundation Models on iOS (`@react-native-ai/apple`, in preview; Bangla not listed). 2. Installed: llama.rn with a GGUF file from the catalog |
| Speech to text | `SpeechRecognizer` (`src/ai/speech`) | whisper.rn (M2) |
| Category suggestions | `CategorySuggester` (`src/ai/category`) | Pure TypeScript from the user's entries, always on, no file |

A built-in model is used only if it handles the language in use; otherwise an installed model; otherwise the feature stays off. LM Link (LM Studio on another computer over Tailscale) is not planned: it needs the network.

## On-device rules for every AI part

These apply to every assistant or "agent" in the app: the category suggester, the voice parser (M2), Ask Your Money (M4), Spending Memory (M4) and any LLM use. Built-in phone models (Gemini Nano, Apple Foundation Models) are the first choice wherever they handle the language (D-38).

1. **Deterministic first.** Rules, dictionaries, statistics and reviewed SQL do the work; a model only fills gaps (wording, messy text, intent) and never computes money.
2. **Works with no model.** Every feature has a model-free path that stays usable (invariant 8). A missing, slow or failing model degrades to it silently.
3. **One small call, structured output.** One short prompt per user action, a fixed instruction, the fewest records needed (never the whole ledger), and a JSON shape checked with Zod. No multi-step agent loops, no tool calls chosen by the model.
4. **Budgets** (D-58). Memory is measured as PSS, including memory-mapped weights. Answer within 2 s with the model already loaded, at most 150 prompt tokens and 16 output tokens, output constrained to the schema (grammar or JSON schema), or fall back. Load the model when the screen that may need it opens, not on the tap. Installed LLMs need 6 GB of RAM by default; the whole app peaks at 700 MB or less on the 4 GB reference phone. Whisper and the LLM are never loaded together, and the LLM is never on the voice path. No work while the app is in the background; nothing runs on a timer.
5. **Load on demand.** Models load on first use, unload in the background or after 2 minutes idle; one model in memory at a time.
6. **Prefer the phone's built-in model,** then an imported one, then the model-free path, picked once per session by measured capability, not by device name.
7. **Cancellable and visible.** A spinner with Cancel after 300 ms; a suggestion always says why. Habit-loop calls are the exception: they run when the card is prepared and fall back to the model-free result without a message (SRS §23.4).
8. **Private.** Nothing leaves the phone; prompts and answers are not logged or stored beyond what the user saves.

## Catalog

Installed models come only from a catalog compiled into the app (`src/ai/models/catalog.ts`): id, capability, provider, official page link, file name, exact size, SHA-256, minimum RAM, minimum free storage, expected peak memory, licence, languages. The app never accepts a model, name or URL that is not in the catalog.

First candidate, to be measured in the spike: Qwen3 0.6B Q4_K_M (about 484 MB, Apache-2.0), plus a smaller model of about 250 MB. A 1B-class model as a heavier option for phones with 8 GB of RAM.

Estimates from the 2026-12-10 review, to be measured on the phone: for Qwen3 0.6B Q4, about 560 MB in total at 512 tokens of context and 600 to 750 MB at 2,048; prompt reading 30 to 80 tokens per second and output 8 to 15 tokens per second on a Helio G85 / Snapdragon 680 class phone; a cold load of 1.5 to 4 s. This is why the default minimum is 6 GB of RAM.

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
- Bundled for the sideloaded beta only (D-166): the APK is about 600 MB more. A Play release needs an install-time asset pack instead; the 200 MB store target stands for that.

## First uses of the LLM

Every answer is a candidate the user confirms: name and icon ideas for a new category; reading a messy note into a draft entry; typed questions in Ask Your Money (M4), which still computes every figure with reviewed SQL.

## Uses in the Money Habit Loop

SRS §23.4 narrows the contract for the habit features: the model picks from a supplied list, returns indices or positions in supplied text, or orders prepared fact cards. It never does arithmetic, never produces an amount and never writes Bangla or Banglish shown to the user (D-40). Six of the fifteen features have an optional call; each has a model-free path. The six calls and their output shapes are listed in SRS §23.4: Beton Din 60 (`{pot_id}`), Bazaar Memory (`{item_id}` or `unknown`), Baki Khata (`{tone}`), Shaptahik Golpo (`{order: [i, j, k]}`), Nijer Niyom (`{category_id, rule_type}`) and Paste-a-Message (`{kind, counterparty_span, amount_span}`). An index, id or span that is not in what the app supplied is rejected. Model calls are added last in each phase, after the model-free path is accepted (SRS §23.10).

## Build order

After M6 (D-59). Every habit-loop call has a model-free path that is accepted first, so the model only adds value on top.

1. Evaluation sets in the repository (synthetic text): 150 rule phrases, 120 bKash, Nagad and bank messages, 200 receipt lines, 60 pot phrases, in English, Bangla script and Latin Banglish. Run on a desktop with llama.cpp and the same model file, prompt and grammar, by hand or nightly, never per PR.
2. Spike on a 6 GB Android phone: llama.rn only, with the candidates above. Measure load time, speed, PSS and battery. Built-in providers (Gemini Nano, Apple Foundation Models) are evaluated again after M6: few target phones have them and neither supports Bangla.
3. Catalog, device check, import with checksum, `installed_models`, the AI models screen with comparison and confirmation.
4. LLM provider and its first use, behind the switch, only for a call that beats the model-free path by 10 points on its evaluation set.

New dependencies (each needs the checks in AGENTS.md §4 and an entry in `docs/dependencies.md`): `llama.rn`, `expo-device` (model files are picked with expo-file-system's `File.pickFileAsync`, as backups are, D-72); the ML Kit GenAI binding once the spike confirms it.

## Lowest phone

6 GB of RAM by default (D-58). The spike's measurements can lower it if a model fits the 4 GB budget.
