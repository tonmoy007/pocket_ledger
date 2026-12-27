# M3b session 5 — receipts and entries (2026-12-10)

> Split by category, described below, was removed on 2026-12-27: a receipt stays one entry and counts by its items (D-270).

Session 5 of the phased order (D-140): receipts and entries linked many to many, so a receipt can be attached to an expense already logged, shared by several expenses, or split into one expense per category; the scanner's duplicate warning becomes "Already logged this?"; the detail screen shows an entry's receipts; and a receipt screen shows the stitched scanned copy, its lines, what the lines were by category and the shop. Decisions D-91 to D-102 in [`plan.md`](../plan.md), design on the [attach canvas](https://claude.ai/artifact/5GSwG7928qU4F5VuXmPuxi).

**Status: built and tested off-device. Not yet run on an emulator or a phone.** Session 5 is done when `e2e:attach` has passed on the emulator and the screens have been looked at in both languages (execution plan §5).

## What was built

| Area | What | Where |
|---|---|---|
| Migration 009 | `transaction_receipts` (many to many, `amount_minor` null = whole receipt while it has one link, one live link per pair, soft delete, ledger triggers), backfilled with one link per scanned entry; `receipt_items.source_part`, `source_box` (D-91, D-100). In the backup (D-99) | `src/db/migrations/009-receipt-links.ts`, `src/db/backup-tables.ts` |
| Rules | Limits (10 receipts per entry, 10 entries per receipt), link amounts never above the total, "Already logged this?" candidates (±2 days and 15%, or same shop, at most 3), "Which is right?" comparison, split builder (lines by category, VAT/discount/rounding on the largest part, parts equal the total), stitched-copy layout, line categories view, month series | `src/domain/receipt-link/` |
| Service | `ReceiptService.attach`; `ReceiptLinkService.link`, `unlink`, `split`, `undo`, `listForEntry`, `listHolders`, `getReceipt`, `findCandidates`, `shopSummary`. Each write is one transaction and one undo group (D-48, D-97), refused with `CHANGED_ELSEWHERE` when the row moved, retry-safe | `src/services/receipt-link-service.ts`, `src/services/receipt-service.ts`, `src/db/repositories/receipt-link-repository.ts` |
| Delete and edit | Deleting an entry removes its links, and a receipt only with its last link; undo brings them back. Lowering an amount below what the receipts cover asks first, then lowers the links in the same undo (D-98) | `src/services/transaction-service.ts`, `src/features/transactions/entry-screen.tsx` |
| Scanner, attach mode | "Add the receipt" on an entry opens the real camera or gallery with a "Receipt for: …" chip; the review shows "Attaching to" with the entry, keeps the entry's category, hides the duplicate card, saves with "Attach receipt", and asks "Which is right?" once when the amount, the date (first receipt only) or the shop differ; a scanned entry keeps its amount and date. The adds-up check still gates the button | `src/features/receipt/review-screen.tsx`, `attach-parts.tsx`, `capture-screen.tsx`, `src/stores/receipt-scan-store.ts` |
| "Already logged this?" | Replaces the inline duplicate notice: up to 3 close expenses with date, "Same date and amount" / "Same shop" / "Has receipts"; tapping one switches the review to attach mode ("New expense instead" goes back). The save dialog stays for an exact match, now "Attach to it" or "Save as new" (amends D-30, D-66) | same |
| Detail screen | "Add the receipt" card (Scan, Gallery); a bar of what the receipts cover against the entry (information only); one card per receipt with photos, covered amount ("of ৳total" when shared), "Shared with N other entries", Open receipt, and ⋯ Link to another entry / Split by category / Remove from this entry; "Add another receipt"; grouped Undo in the usual snackbar | `src/features/transactions/receipts-section.tsx`, `detail-screen.tsx`, `undo-snackbar.tsx`, `src/stores/undo-store.ts` |
| Link dialog | Picks an expense from the candidates of the receipt's date and total, proposes an amount and shows what this entry keeps before saving | `receipts-section.tsx` |
| Split screen | Parts by line category with the entry's part first; tap a line to move it to the next part; add a part by category; the extras note on the largest part; live total; Split with Undo | `src/features/receipt/split-screen.tsx`, `app/receipt/split.tsx` |
| Receipt screen | Shop, date, total and the entries holding it; tabs Scanned copy (photos stacked at one width with dashed seams "Photo 2"; a tapped line is highlighted on its photo), Items (tap to find on the copy), Categories (one thin bar and a list by line category, VAT/discount/rounding apart, labelled "from the item lines", D-101). "Photos were not kept" state | `src/features/receipt/receipt-screen.tsx`, `app/receipt/[id].tsx` |
| Shop sheet | Six months of spending at the shop from entries (bars, visits), and what is bought there in the last 90 days from receipt lines, grouped by `merchant_key` (D-102, §9 C11) | `receipt-screen.tsx` (`ShopSheet`) |
| List and Scan tab | Paperclip and "N receipts" on list rows with attached or several receipts; the Scan tab and Home show "Attached to … · Open · Undo" after an attach from the review | `transactions-screen.tsx`, `saved-snackbar.tsx` |
| CSV | New "Receipts" column with the count of live receipts (D-99) | `src/domain/export/transactions-csv.ts`, `src/db/repositories/export-repository.ts` |
| Copy | 125 new keys in `en` and `bn`; the duplicate dialog reworded | `src/localization/` |
| e2e | `.maestro/receipt-attach.yaml`, `npm run e2e:attach` | |

Motion: receipt cards, parts and the "Already logged this?" card slide in with layout transitions; the highlight on the scanned copy fades in; all follow the system reduce-motion setting.

## Checks run

| Command | Result |
|---|---|
| `npm run verify` | Pass: typecheck (app and tests), lint, Jest 62 suites passed, 2 skipped; 1,431 tests passed, 22 skipped (the SQLCipher backup tests, which CI runs) |
| New tests | `tests/unit/receipt-link-rules.test.ts` (13), `tests/integration/migration-009.test.ts` (2), `tests/integration/receipt-link-service.test.ts` (10); existing tests updated for the receipts list, the link written on save, schema 9 and the CSV column |

No dependency was added and no native config changed, so no native build was run.

## Not verified

- Nothing ran on an emulator or a phone: `e2e:attach` is written, not run. The receipt screen's scanned copy, the highlight position on real photos and the Bangla layouts are unseen.
- Line positions come from the OCR boxes of the prepared photos; that they line up on the stored photos is assumed, not checked on a device.
- The old-backup migration path is covered by the generic SQLCipher restore test (runs in CI), not by a backup made before migration 009.

## Known limitations

- Line categories are empty until session 6, so the Categories tab and the split start from "Not sorted yet" / the entry's category.
- A split part can point at an entry already logged in the service, but the split screen only makes new entries.
- The limit meter on "Which is right?" (D-115) comes with limits in session 6.
- The Shop sheet groups by `merchant_key` until session 6 adds `merchant_aliases`.
- D-91 to D-102 are built as proposed; the owner has not yet confirmed them one by one.

## Next

Run `e2e:attach` on the emulator (Mac, Remote Control) in English and Bangla, then session 6 (line categories, groups and limits).
