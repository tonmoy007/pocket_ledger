---
name: receipt-ocr-intelligence
description: Implement on-device receipt capture, OCR, layout parsing, line-item extraction, and arithmetic reconciliation for PocketLedger. Use for camera, OCR, receipt models, or receipt review.
---

# Receipt OCR and Intelligence

## Mission
Turn receipt images into editable, validated receipt candidates. OCR is imperfect; the application must preserve user control and never silently alter totals.

## Phase 1 OCR scope
Use on-device ML Kit Text Recognition through the selected React Native wrapper for supported Latin-script receipts. ML Kit Text Recognition v2 does not provide Bengali-script recognition. Do not claim Bengali-script receipt support until another engine has been tested and approved.

Keep OCR behind an adapter so the provider can be replaced.

## Pipeline
1. Capture via camera or select from gallery.
2. Validate image type, dimensions, and size.
3. Correct orientation and optionally crop/resize.
4. Run on-device OCR.
5. Preserve text blocks, lines, and bounding boxes where available.
6. Group lines into logical rows using geometry and reading order.
7. Detect merchant, date, item descriptions, quantities, prices, subtotal, tax, discounts, and grand total.
8. Normalize numeric formats and currency.
9. Reconcile arithmetic.
10. Present an editable review screen.
11. Persist receipt, items, and linked transaction atomically after confirmation.

## Parsing strategy
Start with deterministic patterns, labels, and layout heuristics:
- total / grand total / amount due
- subtotal
- tax / VAT
- discount
- quantity × unit price
- common date formats
- common price formats

Keep raw OCR output for troubleshooting within the local session, but do not log receipt content. Avoid brittle assumptions that every receipt has the same column layout.

## Arithmetic rules
Use integer poisha. Validate:
`subtotal + tax - discount = grand total`

Support documented rounding tolerance and receipt-specific adjustments. A mismatch should be flagged for review. Never overwrite the extracted total merely to make the equation balance. Allow the user to edit every relevant value.

## Review UI
Show:
- image preview
- merchant and date
- editable line items
- quantity and unit price
- subtotal, tax, discount, and total
- reconciliation status
- save, retry, and cancel actions

Clearly mark low-confidence or missing fields. If parsing fails, retain a path to manual entry.

## Data integrity
Create receipt, receipt items, and linked transaction in one database transaction. Prevent duplicate submission on repeated taps/retries. Store images in private app storage and define deletion/backup behavior.

## Testing
Build a fixture set of at least 30 varied receipts. Measure merchant/date/line-item/total extraction independently. Include blurry, skewed, faded, crumpled, low-light, multi-column, and partial receipts. Test English/Latin script first; separately document Bengali OCR evaluation.

## Definition of done
The workflow works offline on physical devices, extracted values are editable, arithmetic mismatches are visible, and persistence is atomic.
