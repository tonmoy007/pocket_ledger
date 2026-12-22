# Quick Add items (2026-12-22)

Owner request: preset Quick Add items with configurable name, category and other fields; at entry time only the amount is editable, with a small icon button to open the full detailed entry. Branch `fix/p8.5-pill-tab-label` (stacked on the merged P8.5 polish), decision D-194. UI, domain and settings only: no schema change or migration.

**Status: built and checked with unit/integration tests and the release build on the Android 16 x86_64 emulator. Physical phone, iOS, Bangla and light-theme screenshots are not verified.**

## Design

- **Storage:** `quickAddItems` in the existing `settings` table (D-194), validated by `quickAddItemsSchema` in `src/domain/quick-add/quick-add.ts`. At most 8 items; ids and names unique (name key NFKC-normalised, spaces collapsed, case-insensitive). Bad stored values fall back to `[]`. The key is already covered by backup/restore because `settings` is a backed-up table.
- **Preset fields:** `name` (saved as the entry's merchant), `type`, `categoryId`, `defaultAmountMinor`, optional `description`, optional `notes`, and optional `sphere` when business mode is on.
- **Entry time:** Capture sheet lists offerable presets in a horizontal row. Tapping one opens the quick-add keypad with the default amount pre-filled and only the keypad active. Save writes a `manual` entry dated today through `TransactionService.addManual`, with the usual duplicate check and Undo toast. A small pencil `IconButton` (`quick-add-details`) opens `/transaction/new` with `type`, `merchant`, `description`, `notes`, `sphere`, `categoryId` and the current amount pre-filled; the full form can change every field there.
- **Missing category:** a preset whose live category was removed (or no longer fits the type) is hidden from Capture and shown as "Category missing" in Settings. It is never deleted automatically.
- **Settings:** Settings › Quick add items (`settings-quick-add`) lists presets; add/edit dialog validates name, type, category, amount, limits and duplicate names; delete asks for confirmation. Empty state gives one next step.

## Files

- `src/domain/quick-add/quick-add.ts` (new): `quickAddItemSchema`, `quickAddItemsSchema`, `offerableQuickAddItems`, `quickAddCategory`, `upsertQuickAddItem`, `removeQuickAddItem`, `toQuickAddInput`.
- `src/domain/settings/settings.ts`, `src/services/settings-service.ts`: `quickAddItems` setting and `setQuickAddItems`.
- `src/stores/capture-store.ts`: `openQuickAddPreset`.
- `src/features/capture/capture-sheet.tsx`: presets row from live categories.
- `src/features/capture/quick-add-sheet.tsx`: amount-only preset mode, pre-filled amount, pencil detail button, `toQuickAddInput` save path.
- `src/features/transactions/entry-screen.tsx`: pre-fill `type`, `merchant`, `notes` and `sphere` route params.
- `src/features/settings/quick-add-screen.tsx` (new), `app/settings/quick-add.tsx` (new), `app/_layout.tsx`, `src/features/settings/settings-screen.tsx`: settings screen and route.
- `src/localization/en.ts`, `src/localization/bn.ts`: all new strings in both languages.
- `tests/unit/quick-add.test.ts` (new), `tests/unit/settings.test.ts`, `tests/integration/settings-repository.test.ts`.
- `.maestro/quick-add-preset.yaml` (new), `package.json`: `e2e:quick-add-preset`.

## Verification

| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm run lint` | Passed (no warnings after removing an unused variable) |
| Targeted Jest (`quick-add`, `settings`, `settings-repository`) | 3 suites, 33 tests passed |
| Full `npm run verify` | 107 suites passed, 2,410 passed, 1 skipped |
| `./gradlew assembleRelease -PreactNativeArchitectures=x86_64` | BUILD SUCCESSFUL; installed on the `Medium_Phone_API_36.1` emulator |
| `npm run e2e:quick-add-preset` | Passed on the emulator release build (English, dark): create preset, use it from Capture with amount 150, save, pencil opens the full entry with amount 150.00 and merchant "Lunch" pre-filled |

Not verified: Bangla and light-theme renders, physical phone, iOS build, the delete and edit-preset dialogs in Maestro (covered by unit/source guards only), backup restore round-trip on a device.
