# On-device model: Qwen3.5 0.8B in the beta APK (2026-12-12)

The owner asked to "ship with qwen3.5 0.8 B" and then said "go ahead" to three proposals: put the model inside the sideloaded beta APK, let one helper use it before the accuracy gates exist, and download the file onto the build Mac. Decisions D-160 to D-166 (`docs/plan.md`). This pulls part of session 9 (Phase C, D-140) forward. Branch `claude/project-thread-imu411`.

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
- **Category suggester** (D-162): the rules run first. Only when they find nothing does the model pick one of up to 16 of the user's own category names in Latin letters, using `{pick}` held to the list. The pick shows as "Suggested … by the on-device model". Bangla text never reaches the model. The model sees no amounts. The suggester's budget goes from 800 ms to 2 s. A new gateway tool, `category_names`, is listed in its manifest.
- **Settings › AI on this phone › On-device model** (`model-card.tsx`): off by default, with a device check (RAM) and a confirmation showing size, free space before and after, RAM, licence, battery and what turns on. Then the copy, the 10-second check with its times, Check again, and Remove the copy (with a confirmation). Battery pauses are shown. The phone details now show memory and battery while that screen is open. All strings are in English and Bangla.
- **Settings**: `ai.model` (`on`, `modelId`, `check`) is device-only. It is absent in older settings and read as off (D-164).
- **Maestro**: `npm run e2e:model` (`.maestro/model.yaml`) removes any earlier copy, turns the model on, waits for the check, then types an unknown payee and finds the model's suggestion. It keeps the app's data.

## Measured on the OnePlus 8T (Snapdragon 865, 11.2 GB RAM, Android 14, release build, battery 24% on USB)

| | Repacked weights, mmap | No mmap | **Mapped, no repacking (shipped, D-166)** |
|---|---|---|---|
| App PSS with the model loaded | 1,438 MB | 1,367 MB | **867 to 872 MB** |
| Load | 1.0 s | 1.3 s | **0.5 s** |
| First answer after load | 1,078 ms | 1,073 ms | **1,596 ms** |
| Warm answer (3 runs) | — | — | **678, 693, 734 ms** |
| Output speed | 17 tokens/s | 16 tokens/s | 17 to 18 tokens/s |

- App without the model loaded: PSS 148 to 167 MB. After pressing Home with the model loaded it dropped back to 148 MB, which confirms the background unload.
- The first suggestion seen: "Zxqv Corner" became "Suggested Eating out by the on-device model".
- APK: 748 MB (arm64), against 67 MB before. That is 563 MB of model plus about 118 MB of llama.rn native libraries; Android keeps them uncompressed, and they include llama.rn's OpenCL/Hexagon variant, which is never loaded. Permissions are the same as 0.2.1, and there is no `INTERNET`.
- The full `e2e:model` flow passed on the phone. Copying the model in took under 2 minutes; the exact time was not measured.
- `adb logcat` held no prompt text after the runs. A search for the typed payee found nothing.
- **Against the budgets:**
  - Time (D-58, 2 s with the model loaded): passes on the 8T, with 0.7 s warm and 1.6 s for the first answer after loading.
  - Memory: the model adds about 0.7 GB of PSS, and the mapped file alone is 539 MB. That is over the 500 MB per-call figure used when the model was proposed.
  - D-58's 700 MB whole-app limit is set for the 4 GB reference phone. The model never loads there, because of the 6 GB RAM gate. On a 6 GB phone the app would peak around 0.87 GB, which the owner should accept or tighten.

## Checks run

- `npm run verify`: typecheck, lint and Jest (see the PR for the final count). New tests: `tests/unit/local-model.test.ts` (catalog and build files in step, governor, settings, router model path, the prompt and its answer check, session copy/load/timeout/idle/remove, model access, runHelper fallback) and three integration tests in `category-suggester.test.ts`.
- A release build with `prebuild --clean` and JDK 17, plus `aapt2 dump permissions`. The model is in the APK with the `Stored` method.

## Not verified

- No 6 GB or 4 GB phone. The 8T's figures say nothing about the 6 GB minimum or slower CPUs, where the first answer may pass 2 s and the suggester would then use rules.
- No battery-drain measurement, and no thermal reading (D-138's native module is not built; the governor uses total RAM instead of free memory).
- The model's accuracy against rules is unmeasured, because the session R evaluation sets do not exist (D-161 waiver). The 30-day counts on the helper's sheet cannot show it yet either:
  - `helper_stats` does not separate a kept model pick from a kept rules suggestion.
  - A model answer of "none fits" (-1) counts as "fell back".
  - Telling them apart needs a column or a separate counter, which is follow-up work.
- The prompt token count is held by a character limit (600 characters for 150 tokens). The real count, including the chat template, was not read on the phone. The builder now drops categories from the end until the prompt fits, instead of skipping the call.
- The screens were not checked in Bangla or with large text on the phone. The emulator was not used.
- iOS was not built (`is_model_asset` and the bundle path differ there).
- The signed beta APK was built by hand with Gradle, not with `npm run beta:apk`. Run that once before sharing the APK.

## Open

- A Play release needs an install-time asset pack instead of an APK asset, and a decision on the 200 MB store target.
- llama.rn's unused OpenCL/Hexagon libraries (about 19 MB) could be excluded from packaging once it is checked that the loader falls back cleanly.
- Other helpers' model paths stay behind the D-121 to D-123 gates (session R sets).
