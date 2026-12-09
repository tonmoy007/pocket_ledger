# PocketLedger
## Product Requirements & Technical Implementation Specification
**Version:** 1.2  
**Status:** Developer handoff — Phase 1 MVP (amended 2026-12-09; see Appendix A)  
**Platform:** Android and iOS  
**Architecture:** Offline-first, local-only, AI-assisted personal expense tracker  
**Primary languages:** Bangla, English, Banglish  
**Currency:** BDT (৳) only in Phase 1. The `currency` field is kept so other currencies can be added later

---

# 1. Product Vision

PocketLedger is an offline-first personal finance application that makes expense tracking effortless through manual entry, voice commands, and supermarket receipt scanning.

Unlike conventional expense trackers, PocketLedger will gradually understand a user's financial habits through a feature called **Spending Memory**.

The application should help users:

- Record expenses quickly without navigating complex forms.
- Record expenses using Bangla, English, or Banglish voice input.
- Scan receipts and extract transaction details automatically.
- Understand spending patterns and recurring expenses.
- Ask questions about their financial history.
- Monitor budgets, income, expenses, and upcoming payments.
- Keep all personal financial information on their own device.

## Core product principle

**Don't just track where your money went. Understand where it's going next.**

## Product differentiators

1. Offline voice-based expense entry.
2. Receipt scanning with editable OCR results.
3. Spending Memory — intelligent financial pattern recognition.
4. Ask Your Money — natural-language financial queries.
5. Privacy-first, local-only financial data processing.
6. Simple UX designed for fast, everyday use.

---

# 2. Product Scope

## 2.1 Phase 1 — MVP

| Module | Features | Priority |
|---|---|---|
| Dashboard | Balance, income, expenses, daily/monthly summaries | P0 |
| Manual entry | Add income and expenses | P0 |
| Transaction management | List, search, filter, edit, delete | P0 |
| Categories | Default and custom categories | P0 |
| Voice entry | Bangla, English, Banglish transcription and parsing | P0 |
| Receipt scanning | Camera/gallery, long receipts in several photos, OCR of English receipts, editable extracted data | P0 |
| Receipt items | Merchant, item names, quantities, prices, totals | P0 |
| Reports | Weekly/monthly spending and category breakdown | P0 |
| Financial query | Basic natural-language financial questions | P1 |
| Recurring expenses | Manual recurring entries and basic recurring-payment suggestions | P1 |
| Spending Memory | Basic patterns and weekly insights | P1 |
| Budgets | Monthly per-category budgets and remaining amount | P1 |
| Data management | Passphrase-encrypted backup and restore, CSV export (§16.4) | P0 |
| Localization | Bangla and English UI | P0 |
| Privacy | Local-only storage, offline operation, no network permission in Android release builds | P0 |
| Local models | Settings → AI models: optional local LLM and text-to-speech, installed on demand after a device check and the user's confirmation (`docs/models.md`) | P1 |

P0 features are required for the first usable release. P1 features should be architected from the beginning and implemented after the core transaction workflows are stable.

**Banglish** in this document means two things, and both must be handled:

- *Spoken*: Bangla speech that mixes in English words ("ajke lunch e 350 taka khoroch").
- *Written*: Bangla typed in Latin letters, in typed input or in a transcript.

The speech recognizer may return Bengali script, Latin script, or a mix for the same utterance. The parser (§7) must accept all three.

## 2.2 Explicitly excluded from Phase 1

- User accounts and authentication.
- Cloud backend or synchronization.
- Bank integrations and automatic bank transactions.
- Multi-user or family finance management.
- External AI API calls.
- Always-on voice wake word.
- Custom model training.
- Multi-agent architecture.
- Investment management.
- Social sharing.
- Server-side financial analytics.
- Multi-currency ledgers.
- Cash-flow forecasting (Phase 1.5; see §9.3 D).
- CSV import.
- Network requests by the app, including model downloads.

These exclusions are deliberate to keep the first release small, private, and achievable.

---

# 3. Technology Stack

Use established libraries wherever possible. Avoid building custom native infrastructure unless an existing library cannot satisfy a requirement.

| Layer | Technology | Purpose |
|---|---|---|
| Mobile framework | React Native + Expo | Android/iOS application |
| Language | TypeScript | Application implementation |
| Navigation | Expo Router | File-based navigation |
| UI | React Native Paper | Reusable UI components |
| Styling | React Native StyleSheet | Layout and styling |
| State management | Zustand | Application state |
| Local database | expo-sqlite | Persistent SQLite storage |
| Validation | Zod | Runtime schema validation |
| Audio capture | expo-audio | Microphone recording |
| Speech recognition | whisper.rn | Offline multilingual STT |
| Receipt OCR | @react-native-ml-kit/text-recognition (Android); iOS engine chosen in the native spike | Native OCR |
| Camera | expo-camera | Receipt capture |
| Gallery | expo-image-picker | Image selection |
| Image processing | expo-image-manipulator | Resize, crop, compression |
| Secure storage | expo-secure-store | Encryption key storage |
| Supporting modules | expo-dev-client, expo-crypto, expo-file-system, expo-localization, expo-sharing, expo-document-picker | Development builds, key and ID generation, private files, locale, backup export and import |
| Unit testing | Jest | Business logic tests |
| UI automation | Maestro | Device workflow tests |

### Important implementation constraints

1. Use Expo development builds, not Expo Go, because native speech and OCR integrations require native modules.
2. Start with a small `whisper.rn` integration spike on both Android and iOS before implementing any voice feature (M0-S, §17).
3. Benchmark multilingual Whisper model variants on representative low- and mid-range devices.
4. ML Kit Text Recognition v2 does not support Bengali script. Phase 1 receipt OCR must therefore prioritize English/Latin-script receipts.
5. Bengali-script receipt OCR is a separate research and implementation task. Evaluate Tesseract or PaddleOCR through actual mobile device benchmarks before selecting an implementation.
6. Avoid adding Drizzle ORM in the MVP. Use SQLite repositories and prepared statements directly to reduce dependency and integration overhead.
7. Verify all native package compatibility, maintenance status, licensing, and build requirements before implementation.
8. Phase 1 ships on one fixed Expo SDK. The native spike (M0-S) decides between SDK 58 and the SDK 57 fallback before any voice or OCR feature work.
9. Android release builds must not declare the `INTERNET` permission. Debug builds keep it for the development server only and must never be used for privacy verification.
10. Models (speech, and the optional local LLM and text-to-speech voices) are bundled with the app or imported by the user from a file, after the checks in `docs/models.md`: catalog entry, exact size and SHA-256, a device check and the user's confirmation. The app never downloads them itself; it may open the model's official page in the phone's browser.
11. ML Kit Text Recognition sends usage analytics to Google (device model, app ID, per-install ID, timings, image size; not receipt content), per Google's data-disclosure pages. That conflicts with §16.1. On Android the missing network permission is the control. On iOS, evaluate Apple's on-device text recognition in M0-S; ML Kit may ship on iOS only if the product owner accepts and discloses the analytics.

### Non-functional targets

Initial targets proposed in the 2026-12-08 review. The M0-S spike report confirms or revises them. "Mid-range phone" means an Android phone with 4 GB of RAM.

| Target | Value |
|---|---|
| Minimum OS | Android 7.0 (API 24), iOS 16.4 (set by Expo SDK 58) |
| Store download size | 200 MB or less, including the speech model |
| Cold start to a usable Home screen | 3 s or less on a mid-range phone |
| Voice: end of speech to review card | 5 s or less for a 5-second utterance on a mid-range phone |
| Voice: extra memory while transcribing | 500 MB or less |
| Receipt: image chosen to review screen | 4 s or less on a mid-range phone |
| Transaction list | Smooth scrolling with 10,000 transactions |

### AI architecture decision

Use a hybrid architecture:

- Deterministic parsing for transaction extraction.
- Offline Whisper for speech-to-text.
- Rule-based receipt parsing after OCR.
- Statistical calculations for financial insights.
- Optional local LLM integration through a replaceable interface.
- Optional text-to-speech (the phone's own voice, or an installed voice model) through a replaceable interface.

Models beyond the speech model are installed on demand from Settings → AI models, off by default (`docs/models.md`). The local LLM is not a Phase 1 dependency. It must never directly write transactions or independently determine financial totals.

---

# 4. Application Architecture

Use a modular monolith with clear boundaries between presentation, domain logic, persistence, and intelligence.

```text
PocketLedger
│
├── app/
│   ├── (tabs)/
│   │   ├── index.tsx
│   │   ├── transactions.tsx
│   │   ├── voice.tsx
│   │   ├── scan.tsx
│   │   └── reports.tsx
│   ├── transaction/
│   │   ├── new.tsx
│   │   └── [id].tsx
│   ├── settings/
│   │   └── index.tsx
│   └── _layout.tsx
│
├── src/
│   ├── components/
│   ├── db/
│   │   ├── database.ts
│   │   ├── schema.ts
│   │   ├── migrations/
│   │   └── repositories/
│   │
│   ├── domain/
│   │   ├── transaction/
│   │   ├── category/
│   │   ├── receipt/
│   │   └── money/
│   │
│   ├── services/
│   │   ├── transaction-service.ts
│   │   ├── analytics-service.ts
│   │   ├── voice-service.ts
│   │   ├── receipt-service.ts
│   │   └── intelligence-service.ts
│   │
│   ├── ai/
│   │   ├── speech/
│   │   ├── intent/
│   │   └── receipt/
│   │
│   ├── intelligence/
│   │   ├── spending-memory/
│   │   │   ├── pattern-detector.ts
│   │   │   ├── anomaly-detector.ts
│   │   │   ├── recurring-detector.ts
│   │   │   ├── cashflow-forecast.ts
│   │   │   └── insight-generator.ts
│   │   ├── query/
│   │   │   └── financial-query-engine.ts
│   │   └── rules/
│   │       └── insight-rules.ts
│   │
│   ├── features/
│   │   ├── dashboard/
│   │   ├── transactions/
│   │   ├── categories/
│   │   ├── voice/
│   │   ├── receipt/
│   │   ├── reports/
│   │   └── settings/
│   │
│   ├── localization/
│   │   ├── en.ts
│   │   └── bn.ts
│   │
│   ├── stores/
│   ├── hooks/
│   ├── utils/
│   └── types/
│
├── assets/
│   ├── models/
│   ├── icons/
│   └── images/
│
└── tests/
    ├── unit/
    ├── integration/
    └── fixtures/
```

## Architecture rules

- Screens must remain thin.
- Business rules belong in domain services.
- Database access must go through repositories.
- AI components produce structured candidates, not direct database mutations.
- All financial calculations must be deterministic.
- All transaction writes must pass domain validation.
- AI and OCR modules must be replaceable independently.
- Intelligence modules must operate on confirmed transaction records only.

---

# 5. Database Design

Use SQLite as the primary source of truth.

Store monetary amounts as integer minor units (poisha), never floating-point values.

Phase 1 is single-currency. Services reject any currency other than BDT, so totals never mix currencies.

## 5.1 Transactions

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| type | TEXT | income / expense |
| amount_minor | INTEGER | Amount in poisha |
| currency | TEXT | BDT |
| category_id | TEXT | Category reference |
| merchant | TEXT | Merchant or recipient |
| merchant_key | TEXT | Normalized merchant, for matching only |
| description | TEXT | Transaction description |
| notes | TEXT | Optional free-text note |
| transaction_date | TEXT | Local transaction date |
| source | TEXT | manual / voice / receipt |
| receipt_id | TEXT | Optional receipt reference |
| created_at | TEXT | UTC timestamp |
| updated_at | TEXT | UTC timestamp |
| deleted_at | TEXT | Soft deletion timestamp |

`merchant` keeps what the user entered. `merchant_key` is derived from it and used only for matching and grouping: Unicode NFKC, lower case, punctuation and repeated spaces collapsed, and a trailing legal suffix (Ltd, Limited, Pvt, PLC, Inc, LLC, লিমিটেড, লিঃ) removed. "Agora", "AGORA LTD" and "agora." share one key. Merchant questions (§10) and recurring detection (§9.3 C) match on `merchant_key`.

## 5.2 Categories

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| name | TEXT | Category name |
| icon | TEXT | Icon identifier |
| color | TEXT | UI color |
| type | TEXT | income / expense / both |
| is_default | INTEGER | Default category indicator |
| created_at | TEXT | Creation timestamp |

Suggested default categories:

- Food
- Groceries
- Transportation
- Shopping
- Housing
- Utilities
- Healthcare
- Education
- Entertainment
- Family
- Salary
- Freelance
- Other

## 5.3 Receipts

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| merchant | TEXT | Merchant |
| receipt_date | TEXT | Purchase date |
| subtotal_minor | INTEGER | Subtotal |
| tax_minor | INTEGER | Tax |
| discount_minor | INTEGER | Discount |
| rounding_minor | INTEGER | Printed rounding adjustment, signed |
| total_minor | INTEGER | Final total |
| image_path | TEXT | Path of the first photo, relative to private storage |
| part_count | INTEGER | Number of photos the receipt was read from |
| raw_ocr_text | TEXT | The text that was read, one printed row per line |
| ocr_status | TEXT | pending / completed / failed |
| created_at | TEXT | Timestamp |

A receipt row is written only when the user confirms (§8.1). Phase 1 stores no drafts. `completed` means OCR produced the data the user reviewed. `failed` means OCR failed and the user typed the receipt in. `pending` is reserved and not written in Phase 1.

One receipt creates one expense transaction with one category. Category totals everywhere (dashboard, reports, budgets, insights, queries) are computed from `transactions.category_id` only. The item categories in §5.4 describe items and are never added to category totals.

## 5.4 Receipt Items

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| receipt_id | TEXT | Receipt reference |
| name | TEXT | Product name |
| quantity | REAL | Quantity |
| unit_price_minor | INTEGER | Unit price |
| total_minor | INTEGER | Line total |
| category_id | TEXT | Optional category |

`total_minor` is the line total as read from the receipt or edited by the user. It is never recomputed from quantity × unit price, because quantity is not an integer. Quantity and unit price are stored and shown for reference only.

## 5.5 Action Logs

Store relevant user-confirmed actions for undo and recovery.

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| entity_type | TEXT | Transaction / receipt |
| entity_id | TEXT | Entity reference |
| action_type | TEXT | create / update / delete |
| previous_data | TEXT | Previous state JSON |
| new_data | TEXT | New state JSON |
| created_at | TEXT | Timestamp |

## 5.6 Additional tables

| Table | Purpose |
|---|---|
| settings | App settings as key and value: language, theme, opening balance, week start, speech language mode |
| budgets | Monthly budget per category (§6.6) |
| recurring_expenses | Recurring entries the user created or confirmed (§6.5) |
| insight_dismissals | Insight cards the user dismissed (§9.4) |
| receipt_images | One row per kept photo of a receipt, in top-to-bottom order (§8.7) |

Column-level detail is in `docs/database.md`.

## Database requirements

- Enable SQLite foreign keys.
- Use prepared statements.
- Use database migrations.
- Use atomic transactions for multi-record operations.
- Add indexes for transaction date, category, merchant, and deletion status.
- Use soft deletion where undo is supported.
- Store UTC timestamps and local transaction dates separately.
- Prevent duplicate transaction creation during retry operations.
- Encrypt the database file (§16.2) and run every transaction on the keyed connection.
- Warn before saving a transaction that matches an existing one on date, amount and type, whatever its source (for example the same purchase entered by voice and by receipt, or the same receipt scanned twice). The user decides; nothing is merged or blocked automatically.

---

# 6. Core Conventional Features

## 6.1 Dashboard

The home screen should immediately answer:

- How much money do I have?
- How much did I earn?
- How much did I spend?
- Where did my money go?
- What should I pay attention to?

Display:

1. Current-period balance summary.
2. Total income.
3. Total expenses.
4. Recent transactions.
5. Category spending breakdown.
6. Weekly/monthly comparison.
7. Spending Memory insights.
8. Quick actions for voice, scan, and manual entry.

Balance calculation:

- **Balance** = opening balance + income − expenses, over every confirmed transaction dated from the opening date up to today.
- The opening balance is an optional amount the user sets in Settings, together with the date it was true on. The date defaults to the day it is entered.
- Transactions dated before the opening date are history. They appear in lists and reports and do not change the balance.
- Until an opening balance is set, the card is labelled **Net** (income − expenses), never "Balance".
- The period cards (income, expenses and net for the selected week or month) are separate from the balance and labelled with their period.
- Future-dated transactions count in their own period, not in today's balance.

## 6.2 Manual transaction entry

Fields:

- Transaction type.
- Amount.
- Category.
- Date.
- Merchant or recipient.
- Description.
- Optional notes.

Requirements:

- Amount is mandatory.
- Category defaults can be suggested.
- Date defaults to today.
- Support both income and expense.
- Validate before saving.
- Save without requiring network connectivity.

## 6.3 Transaction management

Provide:

- Chronological transaction list.
- Search by merchant and description.
- Filter by date, category, and transaction type.
- Edit transaction.
- Delete transaction with undo.
- Transaction detail view.
- Source indicators for manual, voice, and receipt entries.

Undo covers deleting and editing a transaction. It is offered right after the action and restores the previous state from the action log. In Phase 1, deleted records stay soft-deleted and action logs are kept. A purge policy is defined in M4 and must be visible to the user.

## 6.4 Reports

Provide:

- Daily, weekly, and monthly totals.
- Income versus expense comparison.
- Category-wise spending.
- Spending trends.
- Month-over-month comparisons.
- Exportable reports.

All calculations must use integer minor currency units.

Weeks start on the device's first day of the week. The user can change this in Settings. Every weekly total, comparison and average uses that setting.

## 6.5 Recurring expenses

Allow users to define recurring entries:

- Rent.
- Internet.
- Electricity.
- Water.
- Mobile bills.
- Subscriptions.
- Loan repayments.
- Other regular payments.

Support configurable frequencies:

- Weekly.
- Monthly.
- Quarterly.
- Yearly.
- Custom interval.

Phase 1 (M4) provides manual recurring configuration and the basic suggestions of §9.3 C. The richer review screen in §12 is Phase 1.5.

## 6.6 Budgets

Phase 1 (M4) lets the user set a monthly budget per expense category and shows the amount remaining.

- A budget exists only if the user created it. Never imply one.
- Remaining = budget − expenses in that category for the current month.
- Budget remaining is not a cash balance and must not be labelled as one.
- Weekly budgets and an overall budget are out of Phase 1.

---

# 7. Voice-Based Expense Entry

This is a primary product feature.

## 7.1 User experience

The user should be able to open the voice screen, speak naturally, review the extracted transaction, and save it.

The workflow must not require users to fill out a long form after speaking.

## 7.2 Voice pipeline

```text
User
 │
 ▼
Microphone
 │
 ▼
expo-audio
 │
 ▼
whisper.rn
 │
 ▼
Speech Transcription
 │
 ▼
Text Normalization
 │
 ▼
Intent Parser
 │
 ▼
Structured Transaction Candidate
 │
 ▼
Zod Validation
 │
 ▼
User Confirmation
 │
 ▼
Transaction Service
 │
 ▼
SQLite
```

## 7.3 Supported examples

Bangla:

- "আজকে বাজারে ১২০০ টাকা খরচ করেছি"
- "গতকাল রিকশা ভাড়া ৮০ টাকা"
- "আজ বেতন পেয়েছি ৫০ হাজার টাকা"

English:

- "Spent 500 taka on lunch."
- "Paid 1200 taka for groceries."
- "Received 50000 taka salary."

Banglish:

- "Ajke lunch e 350 taka khoroch."
- "Bazar korlam 1200 taka."
- "Kalke bus vara 60 taka."

## 7.4 Normalization requirements

Support:

- Bangla numerals.
- English numerals.
- Banglish transliteration.
- Currency variations such as taka, tk, BDT, টাকা.
- Relative dates such as today, yesterday, last Friday.
- Category synonyms.
- Common merchant names.
- Number words and mixed forms: হাজার, লাখ, দেড়, আড়াই, সাড়ে, "baro sho", "twelve hundred", "50 হাজার".

An amount built from number words needs review whenever any word in it is not recognized.

## 7.5 Structured output

Example candidate:

```json
{
  "type": "expense",
  "amount_minor": 120000,
  "currency": "BDT",
  "category": "Groceries",
  "merchant": null,
  "description": "Grocery shopping",
  "transaction_date": "2026-12-08",
  "confidence": "high",
  "missing_fields": []
}
```

The example date is illustrative; use the device's current local date at runtime.

`confidence` is `high`, `medium` or `low`. It is set by rules, not by a model score:

- `high`: one unambiguous amount with a currency word, and a known verb decided the type.
- `medium`: one amount, but the currency word or the verb is missing, or the category came from a synonym.
- `low`: several candidate amounts, an amount built from partly recognized number words, or no category match.

`low` always requires the user to resolve the listed fields before saving.

## 7.6 Parsing strategy

Use deterministic parsing first:

1. Normalize numerals.
2. Detect amount and currency.
3. Identify transaction type.
4. Detect category.
5. Extract merchant and description.
6. Resolve relative date.
7. Validate fields.
8. Generate a transaction candidate.

If the amount is missing or ambiguous, ask the user.

If category confidence is low, suggest a category but allow correction.

Never silently save an uncertain transaction.

Before saving, apply the cross-source duplicate warning from the database requirements in §5.

## 7.7 Voice confirmation

Before saving, show:

- Amount.
- Type.
- Category.
- Date.
- Merchant.
- Description.

Actions:

- Confirm and save.
- Edit.
- Cancel.

An optional local LLM may later improve natural-language understanding, but its output must be validated and treated as untrusted input.

## 7.8 Speech language and transcript script

- The voice screen offers a language mode: Auto, Bangla, English. The native spike (M0-S) sets the default from measured accuracy.
- A Bangla utterance may be transcribed in Bengali script, Latin script, or both. All are valid input to the parser.
- The transcript is shown exactly as recognized, and the user can correct it before parsing.

---

# 8. Supermarket Receipt Scanning

Receipt scanning supports camera capture and gallery import, for receipts of any length. Phase 1 reads receipts printed in English (§8.5).

## 8.1 Pipeline

```text
Camera / Gallery (one or more photos)
      │
      ▼
Image Validation
      │
      ▼
Orientation / Resize
      │
      ▼
OCR, one photo at a time
      │
      ▼
OCR Text + Bounding Boxes
      │
      ▼
Row Grouping (per photo)
      │
      ▼
Ordering and Stitching of photos (§8.7)
      │
      ▼
Receipt Parser
      │
      ├── Merchant
      ├── Date
      ├── Items
      ├── Quantities
      ├── Prices
      ├── Subtotal
      ├── Tax
      └── Discount
      │
      ▼
Arithmetic Validation
      │
      ▼
Editable Review Screen
      │
      ▼
User Confirmation
      │
      ▼
Receipt + Transaction Storage
```

## 8.2 Extraction requirements

Extract where available:

- Merchant name.
- Receipt date.
- Product names.
- Quantities.
- Unit prices.
- Line totals.
- Subtotal.
- Tax.
- Discounts.
- Rounding adjustment.
- Grand total.

## 8.3 Validation

Check:

- Sum of line totals.
- Subtotal.
- Tax.
- Discounts.
- Grand total.

Accepted reconciliations, in integer poisha and within the tolerance:

- `Subtotal + Tax − Discount = Grand Total` (the subtotal excludes tax).
- `Subtotal − Discount = Grand Total` (tax is already included in item prices).
- Either of the above with a printed rounding line.
- When no subtotal is printed, the sum of line totals takes its place.

Flag a mismatch only when none of these holds, and show which rule matched. The default tolerance is ৳1.00 and is configurable.

Two checks are made and reported separately:

- **Items against subtotal.** The sum of the line totals must equal the printed subtotal. This is the check that catches a line that was missed or read twice, which matters most on long receipts (§8.7). The message states the amounts and the difference.
- **Total against the rest.** The printed total must follow from the subtotal (or the items sum), tax, discount and rounding by one of the rules above.

A line whose quantity × unit price does not equal its printed line total is marked for the user to check. The printed line total is kept as read. A whole quantity must match exactly; a weighed quantity may differ by one poisha.

A mismatch never blocks saving: receipts are sometimes printed wrong. A missing total does.

Never silently change the extracted grand total to force reconciliation.

If the receipt cannot be parsed confidently, display the raw OCR text and allow manual correction.

## 8.4 Receipt UX

The user must be able to:

- Retake or select other images.
- See the photos the receipt was read from, and enlarge them.
- Edit merchant.
- Edit receipt date.
- Edit item names.
- Edit quantities.
- Edit item prices.
- Add/remove items.
- Edit subtotal, tax, discount, rounding and total.
- Choose the category of the expense.
- See the text that was read.
- Confirm and save.

Leaving the review without saving asks for confirmation, because a long receipt takes effort to capture. Before saving, apply the duplicate warning from the database requirements in §5.

## 8.5 Language scope

Phase 1 reads receipts printed in English (Latin script). This is the owner's priority (2026-12-08), and the selected ML Kit text recognition does not support Bengali script. The parser's keywords, date formats and number formats are those of English retail receipts in Bangladesh. The app says so on the Scan screen.

Do not advertise full Bengali receipt OCR support until a Bengali OCR engine has been evaluated on actual supermarket receipts and representative devices.

Keep the OCR provider behind an abstraction so another engine can be added without rewriting receipt workflows.

## 8.6 Receipt images and OCR privacy

- Receipt images are stored in private app storage. Unlike the database, they are **not** encrypted in Phase 1. This is a known residual risk on a compromised or unlocked device.
- Settings offers "Delete receipt image after saving". The default keeps the image.
- Images must be excluded from device and cloud backups on both platforms. Verify this in M3.
- OCR must work in the Android release build, which has no network permission (§3).
- The iOS OCR engine is chosen in M0-S (§3, constraint 11). Until then the iOS app lets the user photograph a receipt and type its details.
- The photos as taken are deleted once they have been prepared for reading. The prepared copies are deleted when the receipt is saved, discarded, or saved with "Delete receipt image after saving" on.

## 8.7 Long receipts

Supershop receipts are routinely too long for one photo: held far enough away to fit, the print is too small to read reliably. A long receipt is therefore captured as several photos and joined as text.

### Capture

Live scan (default where text can be read on the device):

- The user points the camera at the top of the receipt, taps Start, and moves the phone slowly down. Photos are taken and read automatically, one at a time; the user does not press a shutter.
- The screen shows one hint at a time: hold the top in view, move down, hold steady, go back up (lines were skipped), photo limit reached. It also shows how many lines and items have been read and whether the total was found.
- A frame that shares no trusted rows with what was read is not added. After two such frames in a row the user is asked to move back up. "Continue anyway" adds the last such frame as a reported gap (see "When joining fails").
- When the total has been read and the numbers add up, the review opens by itself. Done opens it at any time once something was read. Scanning can be paused and resumed.
- Only the fewest photos that together show every row are kept, up to 8. If a ninth would be needed, scanning stops and the user is asked to tap Done.
- A scan started below the top of the receipt misses the header; the review shows those fields as missing.

Manual capture (where text cannot be read on the device yet, or when the user chooses it):

- The user photographs the receipt in parts, from top to bottom, without leaving the camera screen. Up to 8 photos.
- Each photo after the first must begin with the last 2 to 3 printed lines of the photo before it. The camera screen says so and shows the end of the previous photo as a guide.
- The last photo can be removed and retaken.

Gallery:

- From the gallery, the user selects all the photos of one receipt at once. They may be selected in any order.

Native document scanners (ML Kit Document Scanner, VisionKit) were considered and rejected for Android on 2026-12-09: the ML Kit scanner downloads its UI and models through Google Play services at first use, which breaks the no-download rule, and a four-corner page scanner does not help with one tall receipt.

### Joining

- Each photo is read separately and its text is grouped into printed rows. Grouping allows for a tilted photo.
- Consecutive photos are joined by finding the printed rows they share. The comparison is on the text of the rows, so the photos do not need the same distance, angle or lighting, and no image stitching is needed.
- Rows count as the same when their text is nearly identical, which tolerates a character read differently in the two photos.
- An overlap is accepted only when at least two rows with real text match in sequence. Separator lines and a single matching row are not enough, because identical rows are common on receipts.
- Of the shared rows, the upper photo's are kept for the first half and the lower photo's for the second half, because rows at the edge of a photo are the ones most often cut off or blurred.
- For gallery selections the top-to-bottom order is worked out from the shared rows. Camera photos are kept in the order they were taken.
- In the live scan each frame is joined to the rows read so far by the same rule. A frame that lies wholly inside what was already read adds nothing. After a gap the user accepted, frames are joined only below it, never across it.

### When joining fails

- If two photos share nothing that can be trusted, they are placed one after the other and the user is told which two photos did not overlap and that lines between them may be missing or repeated.
- A photo that shows nothing new is skipped, and the user is told.
- The items-against-subtotal check (§8.3) is the safety net: a missed line or a repeated line shows up as the exact amount that is short or over.
- If the bottom of the receipt was not photographed there is no total. The review says so and the receipt cannot be saved until the user types the total.

Nothing is guessed in any of these cases. The user corrects the items or retakes the photos.

---

# 9. New Differentiating Feature: Spending Memory

## 9.1 Purpose

Spending Memory transforms the application from a passive expense recorder into a personal financial assistant.

It analyzes confirmed transactions to understand:

- Normal spending habits.
- Unusual expenses.
- Recurring payments.
- Category trends.
- Upcoming cash outflows.
- Changes in financial behavior.

The system should produce understandable and actionable insights rather than overwhelming users with charts.

## 9.2 Example insights

- "You've spent ৳2,400 on restaurants this week. That's 35% more than your weekly average."
- "You usually spend around ৳800 on groceries every Friday. This week's spending is already ৳1,450."
- "Your recurring expenses are estimated at ৳8,500 this month."
- "You have ৳3,200 remaining in your planned dining budget."
- "Your coffee purchases total ৳1,800 this month."

Every insight must be traceable to actual stored transactions or explicitly configured budgets and recurring expenses.

## 9.3 Spending Memory modules

### A. Spending pattern detection

Identify:

- Most-used categories.
- Average daily/weekly/monthly spending.
- Common shopping days.
- Merchant frequency.
- Category-level trends.
- Regular purchase behavior.

Start with deterministic SQL aggregations and rolling historical averages.

### B. Anomaly detection

Identify unusual transactions and spending spikes.

Examples:

- A grocery expense significantly higher than the user's normal grocery spending.
- Unexpectedly high restaurant spending.
- A transaction substantially larger than the user's historical transaction average.

A basic statistical approach is sufficient:

- Rolling mean.
- Median.
- Median absolute deviation (MAD).
- Category-specific historical baseline.

Avoid making a strong anomaly claim when there is insufficient history.

### C. Recurring expense detection

Detect possible recurring expenses using:

- Similar merchant names.
- Similar transaction amounts.
- Repeated categories.
- Similar time intervals.

For example, repeated internet payments around the same date each month.

Present detected patterns as suggestions:

"This looks like a recurring internet bill. Would you like to save it as a recurring expense?"

Do not automatically classify a payment as a subscription without user confirmation.

### D. Upcoming payments and cash-flow forecasting

Phase 1 (M4):

- Upcoming payments, listed from recurring entries the user created or confirmed, with due dates and amounts.
- Remaining budget per category (§6.6).

Phase 1.5:

- Expected end-of-month spending.
- Projected balance.

Estimates must be labelled as estimates and never presented as guaranteed balances.

### E. Insight generation

Generate short, readable messages from verified analytics results.

Example:

```json
{
  "type": "spending_increase",
  "category": "Food",
  "period": "weekly",
  "current_amount_minor": 240000,
  "baseline_amount_minor": 177800,
  "change_percent": 35,
  "message_key": "weekly_spending_increased",
  "evidence": {
    "method": "weekly_average_v1",
    "weeks_of_history": 8,
    "transaction_count": 31
  }
}
```

Use localization templates for Bangla and English.

An insight carries its evidence instead of a confidence score. Each insight type defines the minimum history it needs. Below that, the insight is not produced.

Do not allow an LLM to invent amounts, percentages, historical records, or financial conclusions.

## 9.4 Spending Memory interface

Add a dedicated section to the dashboard containing:

1. Weekly spending summary.
2. Unusual spending alerts.
3. Recurring expense suggestions.
4. Category trends.
5. Upcoming payment estimates.
6. Actionable recommendations.

Keep insight cards dismissible. Avoid excessive notifications.

---

# 10. Ask Your Money — Natural-Language Financial Queries

## 10.1 Purpose

Users should be able to ask questions about their financial history without manually filtering reports.

Example questions:

- "How much did I spend on food last month?"
- "Compare this month's spending with last month."
- "How much did I spend on groceries this week?"
- "Which category increased the most?"
- "Show my five largest expenses."
- "How much did I spend at Agora?"
- "How much money did I receive this month?"

Support Bangla and English initially. Banglish query support can be improved incrementally.

Phase 1 entry point: an Ask box at the top of the Reports tab, typed input only. Asking by voice comes after voice entry is stable.

Merchant questions match on `merchant_key` (§5.1).

## 10.2 Query architecture

```text
User Question
     │
     ▼
Query Normalization
     │
     ▼
Intent / Entity Extraction
     │
     ▼
Validated Query Specification
     │
     ▼
Financial Query Engine
     │
     ▼
SQLite Aggregation
     │
     ▼
Verified Result
     │
     ▼
Localized Response
```

Example validated query:

```json
{
  "intent": "category_spending",
  "category": "Food",
  "date_range": {
    "start": "2026-11-01",
    "end": "2026-11-30"
  },
  "aggregation": "sum"
}
```

Dates are illustrative. Resolve dates dynamically from the device's locale and timezone.

## 10.3 Security and correctness

- Never execute arbitrary SQL generated by an LLM.
- Use an allowlisted query-intent schema.
- Validate all date ranges and category identifiers.
- Use parameterized queries.
- Calculate financial totals in deterministic application/database logic.
- Provide an understandable response when the query cannot be interpreted.

The local LLM, if introduced later, may translate questions into a validated query specification. It must not directly access unrestricted database operations.

---

# 11. What-If Spending Simulator

**Planned for Phase 2.**

Allow users to evaluate potential purchases before making them.

Example:

"If I spend ৳5,000 on a new phone accessory, how will that affect my monthly budget?"

The simulator should:

1. Accept a proposed amount and category.
2. Calculate the current spending position.
3. Include known upcoming recurring expenses.
4. Calculate the remaining planned budget.
5. Show the hypothetical result.
6. Clearly distinguish simulated transactions from actual transactions.

Never write a hypothetical purchase into the real transaction ledger unless the user explicitly confirms a real transaction.

---

# 12. Subscription and Forgotten Expense Detection

**Planned for Phase 1.5.**

Phase 1 (M4) already suggests recurring payments (§9.3 C). This section adds the dedicated review screen and the fields below.

Identify repeated payments that may represent:

- Streaming subscriptions.
- Internet bills.
- Mobile plans.
- Software subscriptions.
- Membership fees.
- Regular household expenses.

Display:

- Merchant.
- Typical amount.
- Payment frequency.
- Last observed date.
- Next estimated date.
- Detection confidence.

Allow the user to:

- Confirm as recurring.
- Dismiss the suggestion.
- Edit the frequency.
- Create a recurring expense.

The system must distinguish observed history from predicted future payments.

---

# 13. Voice-to-Financial-Memory Workflow

This feature connects the main voice experience with Spending Memory.

Example interaction:

User says:

"আজকে বাজারে ১২০০ টাকা খরচ করেছি"

Application:

1. Captures audio.
2. Transcribes speech offline.
3. Extracts the transaction.
4. Shows a confirmation card.
5. Saves the confirmed expense.
6. Updates the spending analytics.
7. Generates relevant insights.

Example confirmation:

**Expense identified**

| Field | Value |
|---|---|
| Amount | ৳1,200 |
| Category | Groceries |
| Date | Today |
| Source | Voice |

**Financial insight:**

"Your grocery spending is 18% higher than your recent weekly average."

The insight must only appear when sufficient historical data exists to support the comparison.

This feedback loop is central to the product's differentiated experience.

---

# 14. UI/UX Requirements

## 14.1 Main navigation

Use five primary destinations:

1. Home.
2. Transactions.
3. Voice.
4. Scan.
5. Reports.

Settings should be accessible from the dashboard/profile area.

Ask Your Money lives on the Reports tab (§10.1).

## 14.2 Dashboard layout

Recommended order:

1. Current balance and period selector.
2. Income and expense summary.
3. Quick actions: Add, Voice, Scan.
4. Spending Memory insight.
5. Category breakdown.
6. Recent transactions.

## 14.3 Voice screen

Must include:

- Large microphone action.
- Recording state.
- Transcription preview.
- Extracted transaction details.
- Confidence/clarification state.
- Save, edit, and cancel actions.

## 14.4 Receipt screen

Must include:

- Camera and gallery selection.
- Multi-photo capture for long receipts, with an overlap guide and a photo count (§8.7).
- Capture/processing indicator.
- OCR result.
- Editable merchant and receipt fields.
- Editable item list.
- Total reconciliation status.
- Save action.

## 14.5 UX principles

- Optimize for one-handed operation.
- Minimize required fields.
- Make the amount prominent.
- Keep primary actions accessible.
- Avoid excessive dialogs.
- Support dark and light themes.
- Use clear empty states.
- Provide undo for supported destructive actions.
- Never hide uncertainty behind confident AI wording.
- Make offline availability clear.

---

# 15. Localization

Support:

- English UI.
- Bangla UI.
- Bangla voice transcription.
- English voice transcription.
- Banglish voice input.
- Bangla and English number normalization.

Examples of currency recognition:

- 1200 taka
- ১২০০ টাকা
- 1200 tk
- 1.2k taka

Keep the stored currency representation standardized as BDT.

Amount display:

- Group digits the South Asian way: ৳1,00,000, not ৳100,000.
- The English UI uses Latin digits (৳1,00,000.50). The Bangla UI uses Bengali digits (৳১,০০,০০০.৫০).
- Show poisha only when the amount has any.
- Input accepts Latin and Bengali digits in both languages.
- Format from integer poisha with string operations, never floating-point division.

Localization must cover:

- Navigation.
- Categories.
- Dates.
- Amounts.
- Validation messages.
- Voice confirmation.
- Receipt review.
- Spending Memory insights.
- Reports.

Banglish input does not require a Banglish UI translation.

---

# 16. Privacy and Security

Privacy is a product requirement, not an optional enhancement.

## 16.1 Data storage

- Store financial records locally.
- Keep receipt images in private application storage.
- Do not upload transaction or receipt data.
- Do not send audio to external inference APIs.
- Do not include financial information in telemetry.
- Do not add cloud analytics.
- Do not declare the `INTERNET` permission in Android release builds (§3).

## 16.2 Database encryption

Evaluate SQLCipher support through the expo-sqlite configuration plugin and native development builds.

Requirements:

- Store encryption keys using SecureStore.
- Never hardcode keys.
- Verify encrypted database behavior on both platforms.
- Do not silently fall back to plaintext if encryption initialization fails.
- Define secure backup and restore behavior.
- Avoid exposing sensitive database files through unencrypted backups.

Encryption is not complete merely because a key is stored securely. Verify the database file itself is encrypted.

## 16.3 Permissions

Request microphone, camera, and gallery permissions only when the corresponding feature is used.

Provide a clear explanation of why each permission is needed.

## 16.4 Backup, restore and export

The database key is stored on the device only, and operating-system cloud backup is disabled for app data. Without a backup file, uninstalling the app or changing phones loses all data. Backup is therefore P0 and is built in M1.

### Backup

- Started by the user from Settings. Never automatic, never uploaded by the app.
- One file, encrypted with a passphrase the user chooses (at least 8 characters, entered twice). The passphrase is not stored anywhere.
- Authenticated encryption, with the key derived from the passphrase by a slow key-derivation function. A passphrase-keyed SQLCipher export of the live database is the intended mechanism; verify it on both platforms before relying on it. There is no unencrypted fallback.
- The file records the schema version and the app version that wrote it.
- Phase 1 backups contain ledger data, not receipt images. Say so before export.
- The file is handed to the system share sheet or file picker. Temporary copies are deleted afterwards.
- Warn clearly that a forgotten passphrase cannot be recovered.

### Restore

- The user picks a file and enters the passphrase.
- Before changing anything, validate that the passphrase opens the file, the integrity check passes, the schema version is not newer than the app supports, and foreign keys are consistent.
- A backup with an older schema version is migrated on a temporary copy first.
- Show what the backup holds (transaction count, date range, date written) and what will be replaced. Require explicit confirmation.
- Phase 1 restore replaces the current ledger. It does not merge.
- Apply the restore in one database transaction. If any step fails, the current data stays exactly as it was.
- When the ledger is not empty, offer to back up the current data first.

### CSV export

- Transactions only, for use in spreadsheets. UTF-8.
- Amounts are written as decimal taka, derived from integer poisha with string operations.
- The file is unencrypted. Warn before export.
- Cells that begin with `=`, `+`, `-` or `@` are escaped so spreadsheets do not run them as formulas.
- CSV import is out of Phase 1.

### Required tests

Round trip (backup then restore gives identical data), wrong passphrase, corrupted or tampered file, backup from a newer schema, interrupted restore, restore over a non-empty ledger.

---

# 17. Development Milestones

The implementation should proceed incrementally to control coding-agent token usage and integration risk.

## M0 — Project foundation

**Target: Day 1**

Tasks:

- Create Expo TypeScript application.
- Configure Expo Router.
- Configure development builds.
- Install and verify core dependencies.
- Configure theme and localization.
- Configure Zustand.
- Implement SQLite connection.
- Create migrations.
- Seed default categories.
- Add basic navigation.
- Remove the network permission from Android release builds.
- Add a Maestro smoke flow.

Acceptance:

- Android build succeeds.
- iOS build succeeds.
- Database initializes correctly.
- Migrations execute.
- Application launches without network connectivity.
- The Android release build declares no `INTERNET` permission and launches with the device offline.
- The Maestro smoke flow passes on the release build.

## M0-S — Native spike

**Target: before any M2 or M3 feature work. May run alongside M1.**

Tasks:

- Transcribe a bundled recording and a live 16 kHz mono recording with `whisper.rn`, offline, on physical Android and iOS devices.
- Benchmark candidate models for Bangla, English and Banglish accuracy, latency, memory and size.
- Run ML Kit OCR on a Latin-script receipt in the Android release build, which has no network permission.
- Evaluate Apple's on-device text recognition for iOS.
- Capture network traffic during OCR on iOS.
- Verify database encryption on iOS.

Acceptance:

- A written spike report with measured numbers against the targets in §3 and §18.4.
- Decisions recorded: Expo SDK (58 or 57), speech model and how it is packaged, default speech language mode, iOS OCR engine.

## M1 — Core expense management

**Target: Days 2–3**

Tasks:

- Implement transaction repositories.
- Implement transaction domain models.
- Implement manual income/expense entry.
- Implement transaction list.
- Implement edit and delete.
- Implement category management.
- Implement dashboard summaries.
- Implement weekly/monthly reports.
- Implement search and filters.
- Implement undo.
- Implement the opening balance and the balance rules of §6.1.
- Implement amount formatting (§15) and the week-start setting (§6.4).
- Enforce the single currency (BDT) in the transaction service.
- Write `merchant_key` on every transaction write.
- Implement encrypted backup, restore and CSV export (§16.4).

Acceptance:

- Manual transaction CRUD works.
- Totals are mathematically correct.
- Data persists after restart.
- No duplicate transaction creation.
- Undo restores supported changes.
- Backup then restore reproduces the ledger exactly. A wrong passphrase or a damaged file changes nothing.

## M2 — Voice expense entry

**Target: Days 4–6**

Tasks:

- Apply the M0-S decisions (model, packaging, language mode).
- Configure microphone permission.
- Implement audio recording.
- Integrate offline speech recognition.
- Install and load selected speech model.
- Implement Bangla/English/Banglish normalization.
- Implement deterministic intent parser.
- Parse number words (§7.4).
- Warn on cross-source duplicates (§5).
- Implement transaction candidate validation.
- Implement confirmation UI.
- Integrate transaction service.

Acceptance:

- Voice transcription works offline.
- Supported languages are tested on physical devices.
- Ambiguous amounts are not silently saved.
- User can edit extracted fields.
- Confirmed voice transactions are stored correctly.

## M3 — Receipt scanning

**Target: Days 7–9**

Tasks:

- Implement camera capture.
- Implement gallery selection.
- Implement image processing.
- Integrate ML Kit OCR.
- Implement OCR row grouping.
- Implement multi-photo capture, ordering and stitching for long receipts (§8.7).
- Implement merchant and item extraction.
- Implement total reconciliation.
- Implement receipt review UI.
- Store receipt and transaction atomically.
- Store receipt images privately and out of backups; add the delete-after-saving setting (§8.6).
- Verify OCR in the Android release build.

Acceptance:

- English/Latin-script receipt extraction works.
- User can edit OCR results.
- Incorrect totals are flagged.
- Receipt and transaction records remain consistent.
- A long receipt photographed in parts gives the same result as it would from one readable photo; missing overlap and missing lines are reported.
- The targets of §18.4 are met on real receipts, including receipts long enough to need several photos.
- The English-only scope is communicated.

## M4 — Intelligence and release hardening

**Target: Days 10–12**

Tasks:

- Implement Spending Memory aggregation.
- Implement weekly spending insights.
- Implement basic anomaly detection.
- Implement manual recurring entries and recurring-payment suggestions.
- Implement monthly category budgets and the remaining-budget insight (§6.6).
- Implement basic financial query intents and the Ask box on the Reports tab.
- Verify encryption.
- Re-test backup and restore with receipts, budgets and recurring entries present.
- Define and implement the purge policy for soft-deleted records and action logs.
- Test offline operation.
- Improve error handling.
- Run Android/iOS smoke tests.
- Prepare release builds.

Acceptance:

- Insights use confirmed transactions only.
- Every numerical insight can be traced to source data.
- No invented financial calculations.
- Financial queries return deterministic results.
- Local-only behavior is verified.
- Core workflows work on both platforms.

**Gate exception (v1.1):** M1 may run while M0's iOS build and M0-S are still open, because M1 adds no native code. M2 may not start until M0 and M0-S are accepted.

**Gate exception (v1.2):** By owner instruction (2026-12-08) the receipt scanner (M3) is built first, on Android, for English receipts, together with the parts of M1 it needs (money and date handling, saving an expense, a basic transaction list). M3 is still not accepted until its criteria are met on real receipts and physical devices, and iOS receipt reading waits for the OCR engine decision.

**Schedule note:** These are aggressive engineering targets, not guaranteed estimates. Native speech integration, physical-device compatibility, and OCR quality are the highest schedule risks. If they fail, preserve the core transaction application and defer the affected enhancement rather than compromising data correctness.

---

# 18. Testing Strategy

## 18.1 Unit tests

Test:

- Money conversion.
- Bangla numeral normalization.
- Banglish normalization.
- Amount extraction.
- Transaction intent classification.
- Category extraction.
- Relative date resolution.
- Receipt row grouping, including tilted photos.
- Joining and ordering of the photos of a long receipt.
- Receipt line parsing, including numbers broken up by OCR.
- Receipt total reconciliation.
- Transaction validation.
- Anomaly detection.
- Recurring payment detection.
- Financial query specification validation.

## 18.2 Integration tests

Test:

- SQLite CRUD.
- Database migrations.
- Transaction rollback.
- Receipt and transaction atomic writes.
- Receipt item persistence.
- Undo.
- Duplicate prevention.
- Backup and restore.
- Financial analytics.

## 18.3 Device tests

Test on physical Android and iOS devices:

- Microphone permissions.
- Audio recording.
- Offline STT.
- Model loading.
- Low-memory behavior.
- Camera capture.
- Gallery import.
- OCR.
- App restart and persistence.
- Offline functionality.
- Database encryption.
- Backup and restore.

## 18.4 Test datasets

Minimum initial evaluation targets:

- 100 Bangla, English, and Banglish voice utterances.
- 30 representative receipts, at least 10 of them long enough to need several photos.
- Multiple amount formats.
- Multiple date expressions.
- Common supermarket receipt layouts.
- Ambiguous and noisy voice recordings.

Track:

- Speech transcription quality.
- Amount extraction accuracy.
- Category classification accuracy.
- Transaction parsing success.
- Receipt total extraction accuracy.
- Receipt reconciliation success.
- False anomaly rate.

Ownership:

- The product owner supplies the voice recordings and receipt photos, with the consent of the speakers and receipt owners. They stay out of the repository unless cleared for it.
- The development team writes the text corpus (at least 100 transcripts in Bengali script, Latin script and mixed) used for parser tests.

Initial pass targets, to be confirmed or revised in the M0-S report:

| Measure | Target |
|---|---|
| Parser on the text corpus: amount exactly right | 95% or more |
| Parser on the text corpus: wrong amount returned without asking for clarification | 0 |
| Voice end to end (audio to correct amount), English | 90% or more |
| Voice end to end, Bangla | 80% or more |
| Voice end to end, Banglish (mixed speech) | 70% or more |
| Receipts (Latin script): grand total read correctly | 85% or more |
| Receipts: correct receipts wrongly flagged as mismatched | 10% or less |
| Anomaly alerts on the "normal spending" fixture | 0 |

A language that misses its voice target ships labelled as beta or is deferred. Report each language separately.

---

# 19. MVP Acceptance Criteria

The first release is acceptable when:

1. Users can create, edit, delete, and search transactions.
2. Financial calculations are accurate.
3. Transactions persist after application restart.
4. Users can record voice expenses offline.
5. Bangla and English voice workflows are tested.
6. Banglish input has a tested baseline.
7. Uncertain transaction amounts require clarification.
8. Users can scan and review supported receipts, including long receipts taken as several photos.
9. Receipt totals remain editable.
10. Receipt arithmetic inconsistencies are flagged.
11. Weekly and monthly summaries work.
12. Basic Spending Memory insights are generated from actual transaction history.
13. Financial queries use validated, deterministic calculations.
14. Data remains local.
15. Android and iOS builds pass smoke tests.
16. No external AI API is required.
17. No transaction is saved directly from unvalidated AI output.
18. A passphrase-encrypted backup can be restored on a fresh install, and a failed restore changes nothing.
19. The Android release build declares no network permission.
20. The balance, week start and amount format follow §6.1, §6.4 and §15.
21. A missed or repeated line on a long receipt is reported with the amount involved, and nothing is corrected silently.

---

# 20. Coding Agent Implementation Instructions

The coding agent must follow these rules throughout development.

## 20.1 Initial repository inspection

Before writing code:

1. Inspect the existing repository.
2. Identify the current framework and dependency versions.
3. Check the native build configuration.
4. Review package compatibility.
5. Identify existing reusable components.
6. Report architectural risks.
7. Prepare an implementation checklist.

Do not replace working project infrastructure without a clear reason.

## 20.2 Development protocol

Implement one milestone at a time.

For each milestone:

1. Inspect the relevant modules.
2. Define the smallest implementation task.
3. Implement the feature.
4. Add unit or integration tests.
5. Run linting.
6. Run TypeScript checks.
7. Verify platform builds where applicable.
8. Update documentation.
9. Report completed work and remaining issues.

Do not start the next milestone until the current milestone's acceptance criteria are met. The only exception is the gate exception in §17.

## 20.3 Engineering constraints

- Do not invent library APIs.
- Verify dependencies and documentation.
- Avoid unnecessary packages.
- Avoid custom native implementations when an established package works.
- Do not introduce a backend.
- Do not introduce a multi-agent framework.
- Do not train custom models.
- Do not make local LLM inference mandatory.
- Do not let AI components mutate financial records.
- Do not use floating-point monetary calculations.
- Do not silently modify receipt totals.
- Do not hide uncertainty from users.
- Do not over-engineer Phase 1.

## 20.4 Reporting format

At the end of each milestone, report:

- Completed features.
- Files/modules created or modified.
- Dependencies added.
- Tests executed.
- Build results.
- Known limitations.
- Outstanding issues.
- Next milestone recommendation.

---

# 21. Final Deliverables

The development team must deliver:

| Deliverable | Description |
|---|---|
| Android application | Installable Android build |
| iOS application | iOS build |
| Source code | Complete TypeScript/React Native project |
| Database | SQLite schema and migrations |
| Voice module | Offline speech-to-text and transaction parsing |
| Receipt module | OCR and editable receipt extraction |
| Dashboard | Income, expenses, balance, summaries |
| Reports | Category and period-based reports |
| Spending Memory | Initial spending insights and patterns |
| Financial query engine | Basic validated natural-language queries |
| Tests | Unit, integration, and device tests |
| Documentation | Setup, architecture, database, and build guides |
| Dependency inventory | Package versions and license information |

---

# 22. Recommended Implementation Order

To protect delivery time and reduce technical risk, follow this exact order:

1. Build the foundation and database.
2. Prove offline speech, OCR and encryption on Android and iOS (M0-S). This may run alongside steps 3 and 4 and must finish before step 5.
3. Complete manual transaction management, backup and restore.
4. Complete dashboard and reporting.
5. Implement voice transaction entry.
6. Implement receipt scanning and review. (Brought forward by owner instruction; see the v1.2 gate exception in §17.)
7. Add Spending Memory analytics, budgets and recurring entries.
8. Add basic Ask Your Money queries.
9. Complete security, testing, and release hardening.

The application must remain useful even if speech recognition, OCR, or optional local AI is unavailable.

**Final product definition:** PocketLedger is a private, offline-first personal finance application that combines conventional expense tracking with multilingual voice entry, receipt intelligence, and Spending Memory. Its intelligence layer helps users understand spending patterns and upcoming expenses without sending their financial data to external services.

**First coding-agent task:** Inspect the repository, establish the Expo/React Native development environment, and complete M0. Before building any voice or receipt feature, prove that `whisper.rn` can run offline on both target platforms.

---

# Appendix A — Revision history

## 1.3 amendment — 2026-12-10 (proposed)

The owner asked for model providers with on-demand activation of LLM and text-to-speech features, a check of the model and the phone's capacity, a comparison of resource use before installing, and the user's confirmation.

| Section | Change | Decided by |
|---|---|---|
| §2.1 | New row: local models (LLM, TTS), P1, off by default | Owner |
| §3 constraint 10 | Widened from the speech model to every model; catalog, checksum, device check and confirmation required | Owner (feature); default (checks) |
| §3, AI architecture | Text-to-speech added as an optional adapter | Owner |
| §2.2, §3 constraint 9 | Unchanged under option A (the browser downloads, the app imports). Changes only if the owner picks an in-app download (D-35) | Pending owner |

## 1.2 amendment — 2026-12-09

The owner found taking overlapping photos by hand too fiddly and asked for a scanner-like experience.

| Section | Change | Decided by |
|---|---|---|
| §8.7 | Live scan: photos taken and joined automatically while the phone moves down the receipt; hints; continue past a gap; review opens when the numbers add up. Manual capture kept for iOS and on request | Owner (approach and auto-open); design by the development team |
| §8.7 | Native document scanners rejected for Android (runtime download through Google Play services) | Owner |

## 1.2 — 2026-12-08

The owner made the receipt scanner the first feature to build, asked for long receipts to be handled, limited reading to English receipts for now, and delegated two open decisions.

| Section | Change | Decided by |
|---|---|---|
| §2.1, §8, §8.5 | Receipt scanning covers long receipts; Phase 1 reads English receipts | Owner |
| §8.1, §8.7, §14.4 | Long receipts: capture in overlapping photos, joining by shared text rows, ordering of gallery photos, what happens when joining fails | Owner asked for the feature; design by the development team |
| §8.2, §8.3 | Rounding line extracted; items-against-subtotal check reported separately; line check; a mismatch does not block saving | Default |
| §8.4, §8.6 | Photos viewable in review; category chosen in review; confirmation before discarding; temporary photo files deleted | Default |
| §5.3, §5.6 | `rounding_minor`, `part_count`, `raw_ocr_text` on receipts; `receipt_images` table | Default |
| §6.1 | The opening balance has a date; earlier transactions do not change the balance | Owner (delegated) |
| §17, §22 | M3 tasks and acceptance updated; v1.2 gate exception: receipt scanner built first on Android | Owner |
| §18, §19 | Tests and datasets cover long receipts; acceptance item 21 | Default |
| Version 1.1 defaults | All decisions marked "Default" in version 1.1 are confirmed | Owner (delegated) |

## 1.1 — 2026-12-08

Changes from the review of version 1.0. "Owner" means the product owner chose it. "Default" means the development team proposed it and it can be changed. The review items behind each change are listed in `docs/plan.md`.

| Section | Change | Decided by |
|---|---|---|
| Header, §5 | Phase 1 is BDT only; services reject other currencies | Default |
| §2.1 | Banglish defined; rows for budgets, recurring entries, backup and network permission updated | Owner (budgets, backup, network); default (rest) |
| §2.2 | Excluded: multi-currency, cash-flow forecast, CSV import, network requests by the app | Owner (forecast, network); default (rest) |
| §3 | OCR engine per platform; constraints 8 to 11; non-functional targets | Owner (network block); default (targets) |
| §5.1 | `notes` and `merchant_key` added; merchant key rule | Default |
| §5.3, §5.4 | No receipt drafts; one source for category totals; line total never recomputed | Default |
| §5.6 | Additional tables listed | Default |
| §5 requirements | Encrypted database; cross-source duplicate warning | Default |
| §6.1 | Balance defined | Owner |
| §6.3 | Undo covers delete and edit; purge policy deferred to M4 | Default |
| §6.4 | Week start follows the device and can be changed | Default |
| §6.5, §12 | Manual recurring entries and basic suggestions in M4; review screen in Phase 1.5 | Default |
| §6.6 | Monthly category budgets in M4 | Owner |
| §7.4 to §7.8 | Number words; rule-based confidence tiers; language mode and transcript script | Default |
| §8.3 | Accepted reconciliation variants; default tolerance | Default |
| §8.6 | Receipt image storage and OCR privacy | Default |
| §9.3 | Upcoming payments in M4, forecast in Phase 1.5; evidence replaces confidence | Owner (split); default (evidence) |
| §10.1, §14.1 | Ask box on the Reports tab, typed | Default |
| §15 | Amount display format | Owner |
| §16.1, §16.4 | No network permission in Android release; backup, restore and CSV export specified and built in M1 | Owner |
| §17 | M0 additions; M0-S added; M1 to M4 tasks updated; gate exception | Owner (gate, backup timing); default (rest) |
| §18.4 | Dataset ownership and pass targets | Default |
| §19, §20.2, §22 | Acceptance items 18 to 20; gate wording; order amended | Follows from the above |
