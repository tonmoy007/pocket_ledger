# On-demand local models (LLM)

**Status:** since 2026-12-13 no model ships with the app (D-179). The user imports a GGUF file already on the phone (D-178 to D-181), off by default, used only by the category suggester (D-167). The owner asked for on-demand model activation (D-36) and chose to keep the offline promise (D-35): the app never downloads a model itself. Text-to-speech was considered and dropped by the owner (D-37). Qwen3.5 0.8B shipped inside the beta APK from 2026-12-12 to 2026-12-13 (D-166, replaced).

## Shipped: import a model from a file (D-178 to D-181)

| | |
|---|---|
| Where | Settings › AI on this phone › On-device model: **Choose a .gguf file** (system picker, no permission), then **Use another file**, **Check again** and **Remove** |
| Header check | `src/ai/models/gguf.ts` reads the file in place before any copy: magic `GGUF`, version 2 or 3, bounded counts, lengths and offsets (header at most 96 MB), every tensor type one llama.rn 0.13.0's ggml knows, offsets aligned, all tensor data inside the file, a text model (architecture not `clip` and the like, a block count, a tokenizer). Problems: not GGUF, unsupported version, damaged, incomplete, unknown tensor type, not a text model. Each has its own message |
| Comparison | `src/ai/models/imported-model.ts` (`planModel`, D-180): name, parameters, main quantisation, architecture; storage before and after; memory while running (file + KV cache for 512 tokens + 160 MB) against the phone's RAM and the need (max of 5.5 GB and 3 × the estimate); what it replaces; the licence the file states, or that it states none; battery note. Too little memory or storage disables Import |
| Import | `model-session.ts` `importModel`: unloads any loaded model, copies to `models/import.part`, reads the copy's header again and refuses it unless it matches the file shown, takes its SHA-256, then `commit` renames it to `models/<id>.gguf`, writes `models/model.json` last and removes the older model. A failure at any step deletes the part copy and leaves the old model as it was |
| Check | The 10-second check (`model-check.ts`) runs straight after; the switch turns on only if it passes |
| Tested files | `TESTED_MODELS` (by SHA-256): ggml-org's `Qwen3.5-0.8B-Q4_0.gguf` (563,036,064 bytes, `57d19977…f8cf`, Apache-2.0), measured on the OnePlus 8T (D-172, D-173). Shows "Tested with Pocket Ledger"; not a gate. Other files are allowed |
| Runtime | `llama.rn` 0.13.0, CPU only (`src/ai/llm/llama-rn-runtime.ts`), memory-mapped without weight repacking (D-172), context 512, thinking off, greedy, JSON schema output. Built from source with a patch that stops its native logging of prompts (D-173), set up by `plugins/with-llama-rn.js` |
| Use | Category suggester only, English and Latin Banglish, only when its rules find nothing (D-167, D-168). Every other helper: rules |
| Lifecycle | `model-session.ts`: loads when the entry or receipt review screen opens, unloads after 2 minutes idle or when the app leaves the foreground; a call made while it loads takes rules; the governor (`governor.ts`) runs before each call with the imported model's memory need |
| Leftovers | A copy with no record (the beta's bundled copy, an import cut short) is shown as "An older model copy still uses …" with a button to free it. Nothing is deleted unasked |

Measured figures for Qwen3.5 0.8B are in `docs/milestones/local-model-qwen.md`.

Checked 2026-12-13 on the Mac's Android emulator (API 36, arm64, 7 GB RAM, 4 cores; release build, 139 MB APK with no model inside): the header check reads the real Qwen file in 1.2 s on the Mac (qwen35, 752,393,024 parameters, Q4_0, 24 blocks; estimate 721 MB while running, need 5.5 GB); comparison, import, "Tested with Pocket Ledger" (the phone's SHA-256 matched), the 10-second check (load 0.4 s, 21 tokens/s, answer 1,255 ms), a model suggestion on New entry, the not-GGUF and incomplete-file messages all worked, no crash. With 1 core and 3.8 GB the import sat on "Copying" for over 20 minutes in garbage collection, then finished; the header walk now allocates far less (one view per 1 MB chunk, no BigInt or promise per tokenizer word) and the card names each import step. Not yet checked: the leftover-copy line (needs a phone that had the bundled beta) and a real phone.

Accuracy: `sh scripts/fetch-eval-model.sh`, `npm run eval:build`, then `npm run eval:helpers` score each helper with and without a model on made-up sets on a desktop (D-174; `EVAL_MODEL_FILE` picks another file in `models/`). The category suggester did not clear +10 with Qwen3.5 0.8B (+5.2); Qwen3.5 2B did (+10.3, D-175). With import, the user can choose either; the switch stays off until the check passes.

Getting a file: the app opens nothing and downloads nothing. The user gets a GGUF onto the phone any way they like (a browser download, a cable, a file share) and picks it. A Q4_0 or Q4_K_M chat model of 0.5B to 2B parameters fits the 6 GB reference phone.

## What it adds

Settings → **AI on this phone** (named "AI models" before 2026-12-10; proposed D-137, which also adds Helpers and Workflows under it, SRS §24): one card per capability (local assistant / LLM; voice entry / speech to text when M2 lands). Each has a switch, off by default. With every switch off the app behaves exactly as today (AGENTS.md invariant 8).

## Providers

| Capability | Interface | Providers, in order of preference |
|---|---|---|
| LLM | `LocalLanguageModel` (`src/ai/llm`) | 1. Built-in: Gemini Nano through the ML Kit GenAI APIs (Android system service AICore; recent flagship phones; runs offline; Bangla support not stated). Apple's on-device Foundation Models on iOS (`@react-native-ai/apple`, in preview; Bangla not listed). 2. Imported: llama.rn with a GGUF file the user picked (D-178) |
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

## Catalog (dropped, D-178)

The first plan compiled a catalog of allowed models into the app and accepted only files with a listed SHA-256. With import from the user's own files that list cannot be complete, so it is gone. Its safety jobs moved: the header check refuses files llama.cpp would misread, the plan check refuses models the phone cannot hold, the copy is re-checked, and model output stays a candidate validated with Zod. `TESTED_MODELS` only marks files measured with this app.

## Install flow (as built, D-178)

1. **Choose a .gguf file** opens the system picker. Nothing is copied.
2. The header is read in place. A file that fails says why and nothing changes.
3. Comparison (D-180) against this phone: storage before and after, memory estimate and need, what it replaces, licence, battery, what turns on. Import is disabled when the phone is too small.
4. The user taps **Import and check**. Only now is the file copied into private storage, and the copy's header is read again; a copy that does not match is deleted.
5. The SHA-256 of the copy is recorded; the record is written last.
6. The 10-second check loads the model and runs one short synthetic prompt: load time, tokens per second and answer time are stored and shown. Pass: the switch turns on. Fail: it stays imported but off.
7. The model loads on first use and unloads in the background or after 2 minutes idle. One imported model at a time. **Remove** asks first and frees the storage at once.

Built-in models (Gemini Nano, Apple Foundation Models) would skip steps 1 to 5 but keep the switch and the device check.

## Data

- `settings` (device-only `ai.model`): the switch, the imported model's id and the last check (D-170).
- No `installed_models` table: the record `models/model.json` sits next to the one copy in private storage, read through a Zod schema, dropped when it does not match its file.
- Model files are never in backups or CSV exports. After a restore the user imports the model again.

## Rules kept

- Model output is a candidate: Zod validation, user confirmation, then the service writes (invariant 3). No SQL from a model (invariant 4).
- No prompt, answer, amount or payee is logged (invariant 10).
- Nothing is bundled (D-179): the APK carries no model, and `npm run beta:apk` stops if one is inside. The 200 MB store target stands.

## First uses of the LLM

Every answer is a candidate the user confirms: name and icon ideas for a new category; reading a messy note into a draft entry; typed questions in Ask Your Money (M4), which still computes every figure with reviewed SQL.

## Uses in the Money Habit Loop

SRS §23.4 narrows the contract for the habit features: the model picks from a supplied list, returns indices or positions in supplied text, or orders prepared fact cards. It never does arithmetic, never produces an amount and never writes Bangla or Banglish shown to the user (D-40). Six of the fifteen features have an optional call; each has a model-free path. The six calls and their output shapes are listed in SRS §23.4: Beton Din 60 (`{pot_id}`), Bazaar Memory (`{item_id}` or `unknown`), Baki Khata (`{tone}`), Shaptahik Golpo (`{order: [i, j, k]}`), Nijer Niyom (`{category_id, rule_type}`) and Paste-a-Message (`{kind, counterparty_span, amount_span}`). An index, id or span that is not in what the app supplied is rejected. Model calls are added last in each phase, after the model-free path is accepted (SRS §23.10).

## Build order

After M6 (D-59). Every habit-loop call has a model-free path that is accepted first, so the model only adds value on top.

1. Evaluation sets in the repository (synthetic text): 150 rule phrases, 120 bKash, Nagad and bank messages, 200 receipt lines, 60 pot phrases, in English, Bangla script and Latin Banglish. Run on a desktop with llama.cpp and the same model file, prompt and grammar, by hand or nightly, never per PR.
2. Spike on a 6 GB Android phone: llama.rn only, with the candidates above. Measure load time, speed, PSS and battery. Built-in providers (Gemini Nano, Apple Foundation Models) are evaluated again after M6: few target phones have them and neither supports Bangla.
3. Import from a file with a header check, device check, comparison and confirmation (built 2026-12-13, D-178).
4. LLM provider and its first use, behind the switch, only for a call that beats the model-free path by 10 points on its evaluation set.

New dependencies (each needs the checks in AGENTS.md §4 and an entry in `docs/dependencies.md`): `llama.rn`, `expo-device` (model files are picked with expo-file-system's `File.pickFileAsync`, as backups are, D-72); the ML Kit GenAI binding once the spike confirms it.

## Lowest phone

6 GB of RAM by default (D-58). The spike's measurements can lower it if a model fits the 4 GB budget.
