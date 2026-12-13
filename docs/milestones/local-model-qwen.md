# On-device model: Qwen3.5 0.8B in the beta APK (2026-12-12)

> **2026-12-13:** the model no longer ships in the APK (D-179). The user imports a GGUF file in Settings (D-178 to D-181, `docs/models.md`); this file's SHA-256 is in `TESTED_MODELS`, and the measurements below stand for it. `scripts/fetch-model.sh` is now `scripts/fetch-eval-model.sh` (desktop tests only), `plugins/with-bundled-model.js` is now `plugins/with-llama-rn.js`, and `src/ai/models/catalog.ts` is gone.

The owner asked to "ship with qwen3.5 0.8 B" and then said "go ahead" to three proposals: put the model inside the sideloaded beta APK, let one helper use it before the accuracy gates exist, and download the file onto the build Mac. Later the same day the owner also asked for the accuracy tests. Decisions D-166 to D-174 (`docs/plan.md`). This pulls part of session 9 (Phase C, D-140) forward. Branch `claude/project-thread-imu411`.

## What was built

- **Model file**: ggml-org's `Qwen3.5-0.8B-Q4_0.gguf` (563,036,064 bytes, Apache-2.0). Qwen publishes no GGUF of its own, and ggml-org is the llama.cpp project's own account. `scripts/fetch-model.sh` fetches it into the git-ignored `models/` folder and checks its SHA-256. `plugins/with-bundled-model.js` stores it uncompressed under `assets/models/` and adds a keep rule for llama.rn under R8. `npm run beta:apk` stops if the file is missing, does not match, or is compressed in the APK.
- **Catalog** (`src/ai/models/catalog.ts`): one entry with the size, hash, licence, languages, RAM minimum (6 GB, read as at least 5.5 GB) and free-space need.
- **Runtime** (`src/ai/llm/`):
  - the `ModelRuntime` / `LoadedModel` port and the llama.rn adapter, which is CPU only, memory-mapped without repacking, uses a context of 512, turns thinking off, samples greedily and holds output to a JSON schema;
  - `model-session.ts`: a one-time copy out of the APK after a free-space check (a wrong size deletes the copy), load on demand, one call at a time, the prompt budget (150 tokens, 16 out) enforced before the call, a time budget that stops the call, and unload after 2 minutes idle or when the app leaves the foreground;
  - `governor.ts`: the battery cut-off unless charging, Battery Saver, and the RAM minimum;
  - `model-access.ts`: the user's switch plus the governor, which also starts the load;
  - `model-check.ts`: the 10-second check on a synthetic prompt, which stores only times.
- **Router and runner**: a `model` path in `route()` (reasons `no_model_path`, `no_model`, `governor`, `model`). `runHelper` runs a helper's optional `model()` and validates its output with Zod. If the model fails, answers outside the schema, or answers too slowly, the rules answer is used without a message and counted as "fell back".
- **Category suggester** (D-168): the rules run first. Only when they find nothing does the model pick one of up to 16 of the user's own category names in Latin letters, using `{pick}` held to the list. The pick shows as "Suggested … by the on-device model". Bangla text never reaches the model. The model sees no amounts. The suggester's budget goes from 800 ms to 2 s. A new gateway tool, `category_names`, is listed in its manifest.
- **Settings › AI on this phone › On-device model** (`model-card.tsx`): off by default, with a device check (RAM) and a confirmation showing size, free space before and after, RAM, licence, battery and what turns on. Then the copy, the 10-second check with its times, Check again, and Remove the copy (with a confirmation). Battery pauses are shown. The phone details now show memory and battery while that screen is open. All strings are in English and Bangla.
- **Settings**: `ai.model` (`on`, `modelId`, `check`) is device-only. It is absent in older settings and read as off (D-170).
- **Native logging fixed** (D-173): the code review found, and the phone confirmed, that llama.rn's prebuilt libraries write the prompt's token ids to logcat on every call (`I RNLlama: loadPrompt: prompt_tokens = 248045 8678 …`). The ids decode back to the payee and note. llama.rn is now built from source with `patches/llama.rn+0.13.0.patch`, which removes that line and compiles out its other INFO lines; `npm run beta:apk` refuses an APK whose llama.rn libraries still hold the logging string.
- **Accuracy tests** (D-174): see below.
- **Maestro**: `npm run e2e:model` (`.maestro/model.yaml`) removes any earlier copy, turns the model on, waits for the check, then types an unknown payee and finds the model's suggestion. It keeps the app's data.

## Measured on the OnePlus 8T (Snapdragon 865, 11.2 GB RAM, Android 14, release build, battery 24% on USB)

| | Repacked weights, mmap | No mmap | **Mapped, no repacking (shipped, D-172)** |
|---|---|---|---|
| App PSS with the model loaded | 1,438 MB | 1,367 MB | **867 to 872 MB** |
| Load | 1.0 s | 1.3 s | **0.5 s** |
| First answer after load | 1,078 ms | 1,073 ms | **1,596 ms** |
| Warm answer (3 runs) | — | — | **678, 693, 734 ms** |
| Output speed | 17 tokens/s | 16 tokens/s | 17 to 18 tokens/s |

- App without the model loaded: PSS 148 to 167 MB. After pressing Home with the model loaded it dropped back to 148 MB, which confirms the background unload.
- The first suggestion seen: "Zxqv Corner" became "Suggested Eating out by the on-device model".
- APK with the prebuilt llama.rn: 748 MB, against 67 MB before. That is 563 MB of model plus about 118 MB of llama.rn native libraries; Android keeps them uncompressed, and they include llama.rn's OpenCL/Hexagon variant, which is never loaded. Permissions are the same as 0.2.1, and there is no `INTERNET`.
- The full `e2e:model` flow passed on the phone. Copying the model in took under 2 minutes; the exact time was not measured.
- With the prebuilt llama.rn, a search of logcat for the typed payee found nothing, but that search could not see the token ids it did log (corrected above, D-173).
- **Against the budgets:**
  - Time (D-58, 2 s with the model loaded): passes on the 8T, with 0.7 s warm and 1.6 s for the first answer after loading.
  - Memory: the model adds about 0.7 GB of PSS, and the mapped file alone is 539 MB. That is over the 500 MB per-call figure used when the model was proposed.
  - D-58's 700 MB whole-app limit is set for the 4 GB reference phone. The model never loads there, because of the 6 GB RAM gate. On a 6 GB phone the app would peak around 0.87 GB, which the owner should accept or tighten.

## Source build of llama.rn (D-173), measured on the same phone

- Release APK 868 MB, but this hand build carried all four ABIs; `npm run beta:apk` builds arm64 only, like the 748 MB one. The arm64 llama.rn libraries are 109 MB from source against 108 MB prebuilt. `aapt2`: still no `INTERNET`.
- `strings` over every `librnllama*.so` in the APK: no `prompt_tokens = `.
- `npm run e2e:model` passed after `adb install -r` (data kept). Logcat for the whole run: one `W RNLlama` line about the cache, without content; no `prompt_tokens`, no payee.
- The variants built cover the generic, ARMv8, ARMv8.2+dotprod and +i8mm loaders; a phone with only ARMv8.2 fp16 loads the plain ARMv8 library (checked in llama.rn's loader), which works but is slower.
- Four 10-second checks in a row: answer 3,504 ms right after a fresh copy (file not yet in the page cache), then 1,603 ms, 693 ms and 670 ms; load 0.6 s, then 1.0 s; 16 to 18 tokens/s. PSS with the model loaded: 870 to 890 MB.
- The first suggestion after a fresh copy can pass the 2 s budget; that call then takes the rules answer silently, and the next ones are inside it.

## Accuracy tests (D-174)

Made-up sets in `tests/fixtures/eval/` (no personal data, placeholder numbers only): 58 typed expenses in English and Latin Banglish, 74 lines from 10 receipts, 24 receipt headers. Each case says the category or shop name a careful person would pick. Fresh install: no payee history, no remembered lines, no learned model, so the rules use only their built-in words and lists. The model is asked only where the rules have no answer, exactly as in the app.

`npm run eval:build` builds `scripts/eval/llama-eval` from the llama.cpp inside llama.rn; `npm run eval:helpers` runs the sets through it on the Mac's CPU with the model's chat template, a JSON-schema grammar and greedy decoding, set up the way llama.rn does it. The same prompt was not compared answer for answer with the phone.

The first run showed the model picking "Other" for 9 of the 15 typed expenses the rules could not place (1 right). A suggestion of Other helps nobody, so Other is no longer offered to the model (`NEVER_OFFERED`, tested). With that change:

| Helper | Cases | Rules | Rules + model | Points | Model asked | Gate (+10) |
|---|---|---|---|---|---|---|
| category_suggester | 58 | 70.7% | 75.9% | +5.2 | 15 | does not pass |
| line_labeller | 74 | 70.3% | 83.8% | +13.5 | 20 | passes |
| shop_reader | 24 | 54.2% | 66.7% | +12.5 | 19 | passes |

- **The helper that ships with the model, the category suggester, does not pass.** Of its 15 model suggestions, 4 were right (Household for "bulb and switch", Entertainment for Star Cineplex). The other 11 were wrong and specific: 9 of them Household (atta and sugar, mangoes, sandals, a mouse and keyboard). The model never answered "none fits". The suggestion is labelled "by the on-device model" and the user confirms it, but with about 1 in 4 right it is weak help. It stays on under the owner's D-167 waiver, off by default; the owner decides whether to keep it, set it to rules only, or wait for real receipts.
- **The model leans to Household when unsure.** That flatters the receipt-line score (most of its right answers there are kitchen and cleaning goods), so the +13.5 says less than it seems.
- The shop reader passes on made-up headers; it misses when a slogan or area line looks like a name. D-122 asks for sets from the owner's real receipts before any model path ships, so the line labeller and shop reader stay unwired.
- `npm run eval:helpers` prints every case the model was asked about, right or wrong.
- Median answer on the Mac: 0.6 to 1.7 s depending on load; the phone figures above are the ones that count for the budget.
- In the normal `npm test` run the rules baseline (41, 52 and 13 correct) is locked, the scoring is checked with stand-in models, and the model run is skipped (it runs only under `npm run eval:helpers`).

## Candidate models (owner asked 2026-12-12, Mac only)

Same sets, same runner; `EVAL_MODEL_FILE=<file in models/> npm run eval:helpers` tries another GGUF. Points over rules (category suggester / line labeller / shop reader):

| Model | Category descriptions | Category | Lines | Shop | Median on the Mac |
|---|---|---|---|---|---|
| Qwen3.5 0.8B Q4_0 (shipped) | no | +5.2 | +13.5 | +12.5 | 0.6 to 1.7 s |
| Qwen3.5 0.8B Q4_0 | yes | +3.4 | +10.8 | +12.5 | 0.8 s |
| Qwen3.5 2B Q4_0 (unsloth, 1.21 GB, SHA-256 `cd70221b…9bb1`) | no | +10.3 | +17.6 | +33.3 | 1.1 s |
| Qwen3.5 2B Q4_0 | yes | +17.2 | +23.0 | +33.3 | 2.1 s |

- The 0.8B model mostly picks by position: with the category list reversed its picks moved to the new last entries. More words in the prompt do not help it.
- The 2B model passes all three without descriptions; its misses are near ones (Household for a building's service charge, Personal care for sandals).
- Descriptions (a few words per default category, seen only by the model) needed a prompt budget of 256 tokens instead of D-58's 150, and doubled the time per answer. Some of their words are close to words in the sets, so the +17.2 is the likelier one to be flattered.
- Nothing measured on the phone: the 2B file, its memory and its speed on the 8T are open. The 0.8B model answered in 0.7 s there, so the 2B one is likely 1.5 to 2 s without descriptions, near the 2 s budget.

## More candidates and the agentic set (owner asked 2026-12-12, Mac only)

The agentic set (D-175, `tests/fixtures/eval/ask-questions.ts`): 46 Ask Your Money questions in English and Latin Banglish. The model acts as a router: it picks which of the seven reviewed tools answers the question, or none, for the 11 that ask the app to act (pay, send, delete, add), predict, advise or answer something else. It is asked only when the parser finds no tool; dates, category and shop still come from the parser. Rules alone: 24 of 46.

Each model was downloaded only after checking the free disk (6.1 GB at the start; the largest file 0.77 GB), run, and deleted. `models/` now holds only the bundled 0.8B file; 9.3 GB free at the end. All Q4_0. Peak memory is the runner's resident size on the Mac with the model loaded and one answer.

| Model | File | Peak memory | Category | Lines | Shop | Router (agentic) | Median answer |
|---|---|---|---|---|---|---|---|
| Qwen3.5 0.8B (shipped) | 563 MB | 648 MB | +5.2 | +13.5 | +12.5 | -2.2 | 0.5 s |
| Qwen3.5 2B | 1,215 MB | 1,270 MB | **+10.3** | **+17.6** | **+33.3** | +6.5 | 1.1 s |
| Qwen3 0.6B | 429 MB | 547 MB | +5.2 | +9.5 | +25.0 | 0.0 | 0.3 s |
| Qwen2.5 0.5B Instruct | 429 MB | 475 MB | +1.7 | +4.1 | 0.0 | -8.7 | 0.3 s |
| Llama 3.2 1B Instruct | 773 MB | 826 MB | +3.4 | +1.4 | 0.0 | 0.0 | 0.8 s |
| TinyLlama 1.1B Chat | 638 MB | 646 MB | 0.0 | +4.1 | +12.5 | -4.3 | 0.8 s |

Points over rules; the gate is +10. Files: ggml-org (Qwen3 0.6B, Qwen3.5 0.8B), unsloth (Qwen3.5 2B), Qwen (Qwen2.5 0.5B), bartowski (Llama 3.2 1B), TheBloke (TinyLlama); hashes in the run log.

- Only Qwen3.5 2B passes the category suggester gate. No model passes the router: every one of them answered most "do something" questions with a tool instead of none (Qwen3.5 2B: 1 of 5 refused), so a model must never act on its own pick there; the parser and the "I can't answer that yet" path stay in charge.
- Qwen3 0.6B and TinyLlama: llama.cpp's chat grammar for their templates does not start the way their prompt ends, so the runner now falls back to the plain JSON-schema grammar for them (reported per answer as `plainGrammar`). In the app this would need the same handling before either could ship.
- Llama 3.2 ships under the Llama 3.2 Community License, not Apache-2.0; it would need a licence review.

## Review fixes

A code review of the first commit asked for these, now done with tests in `tests/unit/local-model.test.ts`:
- a call past its time budget keeps the session busy until the native call really ends, and an unload waits for it before freeing the model;
- a load asked for while unloading waits for the unload; a failed load is not retried on every screen and reads as off until Check again;
- `runHelper` asks for the model only when its route would use it, so Bangla, Rules only or a switched-off helper never start a load; the entry screen warms the model only when the suggester may use it;
- the 10-second check fails when the load alone used the 10 seconds, and never stores a speed that is not a number;
- the settings card writes only the model part onto the latest settings (no lost changes during a check, no re-render loop), Check again keeps the switch as it was, a check cut short does not turn off a model that already passed, and turning it off is always possible;
- the copy is written to a `.part` file and renamed when complete.

## Checks run

- `npm run verify`: typecheck, lint and Jest (see the PR for the final count). New tests: `tests/unit/local-model.test.ts` (catalog and build files in step, governor, settings, router model path, the prompt and its answer check, session copy/load/timeout/idle/remove, model access, runHelper fallback) and three integration tests in `category-suggester.test.ts`.
- A release build with `prebuild --clean` and JDK 17, plus `aapt2 dump permissions`. The model is in the APK with the `Stored` method.

## Not verified

- No 6 GB or 4 GB phone. The 8T's figures say nothing about the 6 GB minimum or slower CPUs, where the first answer may pass 2 s and the suggester would then use rules.
- No battery-drain measurement, and no thermal reading (D-138's native module is not built; the governor uses total RAM instead of free memory).
- Accuracy is measured on made-up sets on the Mac (above), not on the owner's real receipts or on the phone. The 30-day counts on the helper's sheet cannot show it either:
  - `helper_stats` does not separate a kept model pick from a kept rules suggestion.
  - A model answer of "none fits" (-1) counts as "fell back".
  - Telling them apart needs a column or a separate counter, which is follow-up work.
- The prompt token count is held by a character limit (600 characters for 150 tokens). The real count, including the chat template, was not read on the phone. The builder now drops categories from the end until the prompt fits, instead of skipping the call.
- The screens were not checked in Bangla or with large text on the phone. The emulator was not used.
- iOS was not built (`is_model_asset` and the bundle path differ there).
- The signed beta APK was built by hand with Gradle, not with `npm run beta:apk`. Run that once before sharing the APK; it now also checks the llama.rn libraries.

## Open

- A Play release needs an install-time asset pack instead of an APK asset, and a decision on the 200 MB store target.
- The source build no longer includes the OpenCL/Hexagon library, but llama.rn still copies its Hexagon helper files (about 10 MB) into the APK's assets; they could be excluded.
- The x86-64 llama.rn variant duplicates the generic x86-64 library (about 16 MB) and could be dropped from `RNLLAMA_VARIANTS`.
- Other helpers' model paths stay behind the D-121 to D-123 gates (session R sets).
