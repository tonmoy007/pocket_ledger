# Pocket Ledger
## Product Requirements & Technical Implementation Specification
**Version:** 1.10  
**Status:** Developer handoff — Phase 1 MVP, with the Money Habit Loop specified for the phases after it (amended 2026-12-10, version 1.5 after the architecture review; version 1.6 for the scanner polish session; version 1.7 joins the designs of 2026-12-10 for receipts and entries, line categories, limits and on-device helpers, with their decisions still proposed; version 1.8 replaces the bundled local model with import from a GGUF file; version 1.9 adds the Android home screen widgets; version 1.10 chooses the iOS receipt engine; version 1.11 adds the iPhone home screen widgets; see Appendix A)  
**Platform:** Android and iOS  
**Architecture:** Offline-first, local-only, AI-assisted personal expense tracker  
**Primary languages:** Bangla, English, Banglish  
**Currency:** one currency per ledger, BDT (৳) by default. The user can change it (D-206 to D-209)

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
- Build better money habits through a short weekly loop: plan money when it arrives, see one honest number each day, check cash once a week, and reflect for twenty seconds (§23).
- Keep all personal financial information on their own device.

## Core product principle

**Don't just track where your money went. Understand where it's going next.**

The habit principle, added in version 1.4: **the app earns its place by changing what the user does next, in seconds, without shame.**

## Product differentiators

1. Offline voice-based expense entry.
2. Receipt scanning with editable OCR results.
3. Spending Memory — intelligent financial pattern recognition.
4. Ask Your Money — natural-language financial queries.
5. Privacy-first, local-only financial data processing.
6. Simple UX designed for fast, everyday use.
7. Money Habit Loop — small, evidence-based habits for cash-heavy, irregular-income life in Bangladesh (§23).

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
| Budgets (limits) | Monthly or weekly limits on a category or a parent group, the amount left and calm threshold alerts (§6.6, version 1.7) | P1 |
| Data management | Passphrase-encrypted backup and restore, CSV export (§16.4) | P0 |
| Localization | Bangla and English UI | P0 |
| Privacy | Local-only storage, offline operation, no network permission in Android release builds | P0 |
| Receipts and entries, line categories | A receipt can be attached to any expense; each receipt line gets a category on the phone; categories sit in parent groups (§8.8, §8.9, version 1.7) | P1 |
| Local models | Settings → AI on this phone: optional local LLM, the phone's built-in model or one the user imports after a device check and confirmation (`docs/models.md`) | P1 |
| Home screen widgets | Android and iPhone: Quick add (opens the keypad, the scanner or a saved item) and Today (spent today, and a bar of this month's spending against income). Amounts hidden until turned on; a tap never saves (version 1.9, D-198 to D-203; iPhone in version 1.11, D-267, D-268) | P1 |

The Money Habit Loop (§23) is not part of the Phase 1 scope. It is built in phases H1 to H4 (milestones M5 to M8, §17); since version 1.5 its first phase may be built on Android before Phase 1 is released.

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
- Cash-flow forecasting beyond upcoming payments (§9.3 D). Upcoming payments are built in M4a; a projected balance is replaced by Aaj Koto? (§23.5.1).
- CSV import.
- Network requests by the app, including model downloads.
- The Money Habit Loop (§23), built in its own phases (§17).

Never in scope, in any phase: reading the SMS inbox, contacts access, sending messages on the user's behalf, comparison with other users, and streaks or badges (§23.2, §23.11).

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
| Receipt OCR | @react-native-ml-kit/text-recognition (Android); Apple Vision through our own module (iOS) | Native OCR |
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
4. ML Kit Text Recognition v2 does not support Bengali script. Phase 1 receipt OCR must therefore prioritize English/Latin-script receipts. Android builds bundle only the Latin recognizer and the Devanagari one (kept for the M0-S Bengali check), and turn off the Play-services document scanner that `expo-camera` links by default, because it downloads its models at first use (D-63).
5. Bengali-script receipt OCR is a separate research and implementation task. Evaluate Tesseract or PaddleOCR through actual mobile device benchmarks before selecting an implementation.
6. Avoid adding Drizzle ORM in the MVP. Use SQLite repositories and prepared statements directly to reduce dependency and integration overhead.
7. Verify all native package compatibility, maintenance status, licensing, and build requirements before implementation.
8. Phase 1 ships on one fixed Expo SDK. The native spike (M0-S) decides between SDK 58 and the SDK 57 fallback before any voice or OCR feature work.
9. Android release builds must not declare the `INTERNET` permission. Debug builds keep it for the development server only and must never be used for privacy verification.
10. Speech models are bundled with the app. The optional local LLM is never bundled: the user imports a GGUF file already on the phone (version 1.8), after the checks in `docs/models.md`: a header check of the file, a device check of memory and storage with the expected resource use shown, the user's confirmation, a second header check of the copy and a 10-second check. The app never downloads a model itself.
11. ML Kit Text Recognition sends usage analytics to Google (device model, app ID, per-install ID, timings, image size; not receipt content), per Google's data-disclosure pages. That conflicts with §16.1. On Android the missing network permission is the control. On iOS the app reads receipts with Apple's on-device text recognition (Vision), and ML Kit is not linked at all; it may ship there only if the product owner accepts and discloses the analytics.

### Non-functional targets

Initial targets proposed in the 2026-12-08 review and extended in version 1.5. The M0-S-A spike report confirms or revises them. "Mid-range phone" means an Android phone with 4 GB of RAM; one such phone (Helio G85 / G99 or Snapdragon 680 class, Android 12 to 14) is the reference phone for every target. Memory is measured as PSS, including memory-mapped model weights.

| Target | Value |
|---|---|
| Minimum OS | Android 7.0 (API 24), iOS 16.4 (set by Expo SDK 58) |
| Store download size | 200 MB or less, including the speech model |
| Cold start to a usable Home screen | 3 s or less on a mid-range phone |
| Voice: end of speech to review card | 5 s or less for a 5-second utterance on a mid-range phone |
| Voice: extra memory while transcribing | 500 MB or less |
| Receipt: image chosen to review screen | 4 s or less on a mid-range phone |
| Transaction list | Smooth scrolling with 10,000 transactions |
| Home with 20,000 transactions | Database open and checks 600 ms or less; balance card shown within 1.5 s; habit and insight cards at most 500 ms later, shown as they arrive; each Home query 50 ms or less at the 95th percentile |
| Whole-app memory peak | 700 MB or less on the reference phone |
| Optional local LLM | Answer within 2 s with the model already loaded, at most 150 prompt tokens and 16 output tokens, output constrained to the schema. Installed models need 6 GB of RAM by default. Whisper and the LLM are never loaded together (`docs/models.md`) |
| Background work | None: no background CPU, no wakelocks, nothing on a timer |
| Startup queue (version 1.7, proposed D-133) | The rules-only work after unlock (settings, run journal, app-open workflows, card order) within 250 ms on the reference phone; no model loads at startup. Adds to the Home row, does not replace it |

### AI architecture decision

Use a hybrid architecture:

- Deterministic parsing for transaction extraction.
- Offline Whisper for speech-to-text.
- Rule-based receipt parsing after OCR.
- Statistical calculations for financial insights.
- Optional local LLM integration through a replaceable interface.

Models beyond the speech model are installed on demand from Settings → AI on this phone, off by default (`docs/models.md`). The local LLM is not a Phase 1 dependency. It must never directly write transactions or independently determine financial totals.

Role of each layer, from version 1.4:

| Layer | Does | Sections |
|---|---|---|
| Capture | Turns speech, receipts and pasted messages into draft entries the user confirms | §7, §8, §23.5.12 |
| Fact engine | Computes every figure from confirmed records with reviewed code | §9, §10 |
| Habit loop | Puts one verified fact or one small decision in front of the user at the right moment | §23 |
| Optional model | Picks, matches and orders among options the app supplies. It never calculates and never writes user-facing Bangla | §23.4, `docs/models.md` |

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

A ledger has one currency, so totals never mix currencies. It is BDT until the user changes it in Settings › Currency (D-206). With amounts saved, the change first warns and asks what happens to them: convert at a typed rate, keep the same numbers, or start fresh (D-207). It can be undone for 7 days (D-208).

## 5.1 Transactions

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| type | TEXT | income / expense |
| amount_minor | INTEGER | Amount in poisha |
| currency | TEXT | The ledger's currency, BDT by default |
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
| typed | INTEGER | 1 for the items of an entry typed by hand (§6.2); not a receipt to the user |
| created_at | TEXT | Timestamp |

A receipt row is written only when the user confirms (§8.1). Phase 1 stores no drafts. `completed` means OCR produced the data the user reviewed. `failed` means OCR failed and the user typed the receipt in. `pending` is reserved and not written in Phase 1.

A scanned receipt creates one expense transaction. It has one main category, and counts under the categories of its items (D-270, §8.9). Since version 1.7 receipts and entries are linked many to many (§8.8): an entry can hold several receipts and a receipt can be split across several entries. `transactions.receipt_id` keeps meaning "made by scanning this receipt"; which receipts an entry holds is read from the `transaction_receipts` links. Category totals everywhere (dashboard, reports, budgets, insights, queries) are computed from `transactions.category_id` only. The item categories in §5.4 describe items and are never added to category totals.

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
| item_kind | TEXT | Hidden item kind (about 25, in code), version 1.7 (§8.9) |
| category_source | TEXT | memory / list / shop / learned / model / user / fallback, version 1.7 |
| category_confidence | TEXT | sure / unsure, version 1.7 |
| source_part, source_box | INTEGER, TEXT | Photo the line was read from and its position on it, as fractions, version 1.7 (§8.8) |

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
| budgets | Limit on a category or a parent group, monthly or weekly, with alert levels (§6.6; rebuilt in migration 010, version 1.7) |
| transaction_receipts | Links between entries and receipts, with the amount of the receipt each entry covers (§8.8, version 1.7) |
| category_groups | Parent groups of categories; `categories.group_id` (§8.9, version 1.7) |
| item_aliases | Learned receipt-line names → category and item kind; later items for Bazaar Memory (§8.9, §23.9) |
| merchant_aliases | Shop identity by BIN / VAT number, phone or printed name (§8.9, version 1.7) |
| workflow_runs | Run journal of the helper workflows; ids and status only; not backed up (§24, version 1.7) |
| recurring_expenses | Recurring entries the user created or confirmed (§6.5) |
| insight_dismissals | Insight cards the user dismissed (§9.4) |
| receipt_images | One row per kept photo of a receipt, in top-to-bottom order (§8.7) |

Column-level detail is in `docs/database.md`. The tables and columns planned for the Money Habit Loop are listed in §23.9.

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

Items (D-271 to D-273). An expense can list what was bought, up to 100 items, each with a name, an optional quantity, what was paid and its own category:

- It stays one entry and counts under the categories of its items, as a receipt does (§8.8).
- The amount follows the items until the user types another. A typed amount is never changed silently; the difference is shown.
- Items bought before are suggested with their last price, those from this shop first. A suggestion only fills the fields.
- Attaching a receipt replaces the typed items, with undo.

## 6.3 Transaction management

Provide:

- Chronological transaction list.
- Search by merchant and description.
- Filter by date, category, and transaction type.
- Edit transaction.
- Delete transaction with undo, also by swiping its row left.
- A long tap on a row offers edit, add again today, repeat, change category, attach a receipt and delete; screen readers get the same actions by name.
- Transaction detail view.
- Source indicators for manual, voice, and receipt entries.

Undo covers deleting and editing a transaction. It is offered right after the action and restores the previous state from the action log. In Phase 1, deleted records stay soft-deleted and action logs are kept. A purge policy is defined in M4b and must be visible to the user.

## 6.4 Reports

Provide:

- Daily, weekly, and monthly totals.
- Income versus expense comparison.
- Category-wise spending.
- Spending trends.
- Month-over-month comparisons.
- A jump to any week, month or year, and a custom range of days compared with the same number of days before it.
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

Income can repeat in the same way (salary, rent received). It is recorded only when the user taps Received, and its next date counts as the next expected income (D-256). Any entry can start a repeating one with "Repeat this".

Manual recurring configuration, the suggestions of §9.3 C and the review screen of §12 are built in M4a (§17), before the habit loop's first phase.

Reminders before a bill is due and one-tap recording when it is paid are specified in §23.5.15 (phase H1).

## 6.6 Budgets (limits)

Phase 1 (M4b) lets the user set a limit on an expense category or a parent group (§8.9), monthly or weekly, and shows the amount left. Version 1.7 (proposed D-113 to D-118, D-142) widens the original monthly per-category budget.

- A limit exists only if the user created it. Never imply one. The set-limit screen starts at the user's usual (median of the last 3 months, rounded up to ৳500); none is suggested for essentials.
- Left = limit − confirmed expenses in that category or group for the current period, by entry date. A receipt with items of several categories counts per category (D-270); Untracked counts only toward an Other limit.
- The amount left is not a cash balance and must not be labelled as one. No rollover.
- Alert levels (proposed, not yet confirmed by the owner): Close at 80% and Reached at 100% on, Halfway at 50% off, Pace from day 7 of a month (day 3 of a week) when the projection ends 10% or more above, at most once a week. Each fires once per period per limit.
- Where: a live meter on the entry screen and the scan and voice reviews ("After this: ৳400 left for 21 days"), one Home card in the Spending Memory slot (§23.6), ticks in Reports. Checks run on save and app open only. Phone notifications wait for the library decision (§23.7) and never carry an amount or category.
- Wording follows §23.2: no red, no "overspent" or "warning"; past the limit "This takes you ৳150 past the limit you set", with Raise it, Keep it, Hide till next month. Saving is never blocked.
- Limits do not change Aaj Koto? (§23.5.1). A cap on a single purchase is Nijer Niyom's job (§23.5.9).
- An overall budget is out of Phase 1.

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

### Card machine slips (D-250)

A slip from a card machine shows a payment and no items. It is recognised by its own printed marks (terminal, batch, approval and similar), of which at least three must be found. The shop, date and amount are read; the bank's name is never taken as the shop, and text printed sideways along the edge is ignored. An amount without a readable label, or with a damaged decimal point, is shown for the user to check and stops the receipt from being called ready to save.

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

A weight printed to two decimals is itself rounded, so its line may differ by up to half a hundredth of the unit price.

When the printed amount of a line cannot be read but its quantity and unit price can, the line shows quantity × unit price, says that the amount was worked out, and is marked for the user to check (D-250). The grand total is never worked out this way.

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

The review is built for a busy day (D-66):

- The top shows the total, whether the numbers add up, the shop, the date and the category. When everything adds up, the date was read and nothing needs a look, the save button says "Looks right, save"; the user can save without opening anything else.
- Lines that need a look are listed first, with the count. Each one opens with the strip of the photo it was read from, and "Next to check" moves to the following one. The full item list is folded away on long receipts.
- When the items do not match the subtotal, the review offers fixes it can prove from the numbers: remove a line that is repeated or whose amount equals the difference, add a line for the difference, or use quantity × unit price where that closes the gap. A fix is applied only when the user taps it, and can be undone. Nothing is changed by the app on its own.
- A row with an amount that could not be read as an item is shown with its strip of the photo. "Add" opens it as a new line with the name and the numbers in their own fields (D-250).
- When the user changes a line's quantity or unit price, the new line total is offered, not filled in (D-250).
- The date is chosen from chips (the date read, today, yesterday) or a date picker; the review says when the date was not read.
- Categories are shown as chips with the suggestion first and its reason. A high-confidence suggestion is preselected until the user taps another chip.
- The duplicate warning is shown inline in the review, not only as a dialog on save. From version 1.7 it becomes the "Already logged this?" card of §8.8.
- After saving, the app goes back to where the scan started and shows "Receipt saved" with Undo for 8 seconds. Undo deletes the entry by the same rules as §6 delete.

## 8.5 Language scope

Phase 1 reads receipts printed in English (Latin script). This is the owner's priority (2026-12-08), and the selected ML Kit text recognition does not support Bengali script. The parser's keywords, date formats and number formats are those of English retail receipts in Bangladesh. The app says so on the Scan screen.

Do not advertise full Bengali receipt OCR support until a Bengali OCR engine has been evaluated on actual supermarket receipts and representative devices.

Keep the OCR provider behind an abstraction so another engine can be added without rewriting receipt workflows.

Until Bengali OCR exists, a line whose name looks like Bengali script misread as Latin (Bengali letters, very few vowels, or words broken by symbols) is marked for review, and the review says that lines printed in Bangla may be misread. Bangla digits are read as digits (D-67).

## 8.6 Receipt images and OCR privacy

- Receipt images are stored in private app storage. Unlike the database, they are **not** encrypted in Phase 1. This is a known residual risk on a compromised or unlocked device.
- Settings offers "Delete receipt image after saving". The default keeps the image.
- Images must be excluded from device and cloud backups on both platforms. Verify this in M3.
- OCR must work in the Android release build, which has no network permission (§3).
- iOS reads receipts with Apple Vision (§3, constraint 11), which is part of iOS: no model in the app, no download, no Apple Intelligence needed.
- The photos as taken are deleted once they have been prepared for reading. The prepared copies are deleted when the receipt is saved, discarded, or saved with "Delete receipt image after saving" on.

## 8.7 Long receipts

Supershop receipts are routinely too long for one photo: held far enough away to fit, the print is too small to read reliably. A long receipt is therefore captured as several photos and joined as text.

### Capture

Live scan (default where text can be read on the device):

- The camera opens from the Scan tab, the Home tile or the launcher shortcut "Scan receipt" and first only aims. Scanning starts when the user taps **Start**, or by itself once the phone has been held still over readable text for one second (D-252). Without a gyroscope only Start begins it. The user then moves the phone slowly down the receipt. Photos are taken and read automatically, one at a time; the user does not press a shutter.
- A photo is taken only when the phone has been steady for a moment (gyroscope; up to 1.2 s wait), at a size picked for reading rather than the camera's full resolution (short side 1080 to 1600 pixels) (D-65).
- The screen shows one hint at a time: hold the top in view, move down, slow down, hold steady, go back up (lines were skipped), photo limit reached. A calm hint changes only after it has held for two frames or 0.8 s, so the text does not flicker; urgent hints show at once. A short vibration confirms each joined photo and warns on a skip. Screen readers hear the important changes, at most every 3 seconds.
- A photo the camera could not take is tried again without the user noticing, at first with the same camera and then with a restarted one. Only when that fails too does the screen say so, with a short reason, and offer to try again. This applies to manual capture as well (D-249).
- When the light is too low for three frames in a row and the torch is off, the screen offers to turn it on.
- A frame that shares no trusted rows with what was read is not added. After two such frames in a row the user is asked to move back up. "Continue anyway" adds the last such frame as a reported gap (see "When joining fails").
- When the total has been read and the numbers add up, the screen says so and the review opens by itself after 0.6 s unless the user taps "Keep scanning". Done opens it at any time once something was read. Scanning can be paused and resumed.
- Only the fewest photos that together show every row are kept, up to 12 (D-252). If one more would be needed, scanning stops and the user is asked to tap Done.
- Every row read keeps its place on one of the kept photos, so the review can show the print behind each line. When a row was read more than once, a clean reading replaces a garbled one (D-254).
- A scan started below the top of the receipt misses the header; the review shows those fields as missing. When the camera then shows the part above, together with rows already read, it is added at the top (D-258).

Manual capture (where text cannot be read on the device yet, or when the user chooses it):

- The user photographs the receipt in parts, from top to bottom, without leaving the camera screen. Up to 12 photos.
- Each photo after the first must begin with the last 2 to 3 printed lines of the photo before it. The camera screen says so and shows the end of the previous photo as a guide.
- The photo after a gap is kept at once and the gap is marked; the user can fill it at any time.
- A photo on which nothing could be read is kept, so a receipt can still be typed in and saved with its photo.

Both ways (D-252, D-253):

- **Frame.** Two lines across the camera show what will be read; the area outside them is dimmed and its text is ignored. The user drags the lines, and the app remembers them on this phone. Until then they follow what the screen's own buttons leave free.
- **What is scanned.** The photos taken so far are shown as a strip in receipt order, with the last line read under it, so the user knows where to go on. The shop, the items and the total each get a tick once they are read.
- **What is missing.** The strip shows a marked place wherever two photos do not join, and at the top when no shop name was read. Tapping it takes one photo for that place. If that photo joins both neighbours the mark goes away. The app cannot know how long a receipt is, so without a total it only says that the total was not found yet.
- **One photo.** Tapping a photo in the strip shows it large. The user can move its two lines, take it again, or remove it. The text is joined again at once. A new photo on which nothing can be read does not replace the old one. The photo itself is never cut, so the lines can always be moved back.
- **Scan again** removes every photo, after asking, and starts from the beginning. The review screen offers **Retake photos**, which does the same and keeps the entry the receipt was being added to.
- After a photo was changed the live scan waits; the user taps Resume or Done.

Gallery:

- From the gallery, the user selects all the photos of one receipt at once. They may be selected in any order.

Native document scanners (ML Kit Document Scanner, VisionKit) were considered and rejected for Android on 2026-12-09: the ML Kit scanner downloads its UI and models through Google Play services at first use, which breaks the no-download rule, and a four-corner page scanner does not help with one tall receipt.

### Joining

- Each photo is read separately and its text is grouped into printed rows. Grouping allows for a tilted photo and for paper that curves, where the tilt changes from top to bottom (D-258).
- Consecutive photos are joined by finding the printed rows they share. The comparison is on the text of the rows, so the photos do not need the same distance, angle or lighting, and no image stitching is needed. A row that only one of the two photos shows, or that one of them split in two, does not break the join (D-258).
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

## 8.8 Receipts and entries (version 1.7)

Added from the 2026-12-10 design (decisions D-91 to D-102 in `docs/plan.md`, proposed unless marked). Milestone M3b.

- **Many to many.** An expense can hold up to 10 receipts and a receipt can feed up to 10 entries, through `transaction_receipts` links that each carry the amount of the receipt the entry covers (null only while the receipt has one link). Links never add money: totals still come from entries only (§5.3). Live link amounts of a receipt never add up to more than its total. Income and Pocket Check entries take no receipts.
- **Ways in.** "Add the receipt" on the entry's detail screen, "+ Add another receipt", and the scan review's **"Already logged this?"** card: up to 3 expenses within 2 days of the receipt date and within 15% of its total, or at the same shop. It replaces the old inline duplicate notice and "Save anyway" dialog. Attaching reuses the live capture and review screens in attach mode: an "Attaching to" chip, the entry's category kept, no duplicate warning, "Attach receipt". The adds-up check of §8.3 still gates first.
- **When totals differ.** One "Which is right?" sheet with the receipts pre-selected and the limit meter (§6.6) for each choice. The date is asked only for an entry's first receipt. A typed shop name is kept; "Receipt says X · Use it" offers the read one.
- **Counted by items (D-270).** A receipt stays one entry. Reports by category and group, Home, limits, pots, spending rules, Ask Your Money, insights, the list's category filter and the CSV count each category's share of it; balances, wallets and daily or monthly totals count the entry. The shares add up to the entry's amount exactly: discount, VAT and rounding are shared by size, and money no item explains counts under the entry's own category. The entry's screen lists the items under each category with that category's amount, lets the user change an item's category, and can count all of it as one category. Splitting by category (D-96) was removed; entries split earlier can be put back as one, with undo.
- **Delete.** Deleting an entry removes its links; a receipt is hidden only when its last link goes. Undo brings both back.
- **Receipt screen.** A long receipt's photos shown as one tall paper with thin seams, tap a line to see what it was read as; Items; Categories (item categories, labelled as such, never in totals); a Shop sheet with this month, visits, a 6-month chart and what you buy there.
- **Backup and CSV.** Links are backed up; photos are not (§8.6). CSV gains a receipts (count) column.

## 8.9 Line categories, parent groups and the shop reader (version 1.7)

Added from the 2026-12-10 design (decisions D-103 to D-123). Milestone M3b, with limits in M4b.

- **Parent groups.** Seven expense groups (owner-approved): Food & bazaar (Groceries, Food), Home & bills (Housing, Utilities, Household), Health & care (Healthcare, Personal care), Getting around (Transportation, Eating out), Family & learning (Family, Education), Lifestyle (Shopping, Entertainment), Other (Other, Untracked); and Earnings for income. Household, Personal care and Eating out are new default categories; Food keeps its name. Groups are display only: a group total is the sum of its categories. Users can rename, reorder and move categories, up to 12 groups.
- **Line categories.** Every receipt line gets a category on the phone, trying in order: the user's own memory of that item, a built-in Bangladesh brand and word list (English, Banglish, Bangla), the shop's type, a small learned model trained on the user's fixes, an optional local model tie-break (§24), then the entry's category. Each line shows its reason; unsure lines show "? Check" but never block saving. A fix is remembered with Undo.
- **Entry category.** The suggested entry category is the one with the largest item share. It gives the entry its icon, and counts the items still to check until the user places them (D-270).
- **Shop reader.** Memory by BIN / VAT number, phone or name; a built-in list of Bangladeshi chains with their type; the header parser; an optional model that points at one of the header lines; then header chips to tap. Invoice category: items, the user's usual at that shop, shop type, optional model, the user.
- **Money stays honest.** Item-level figures appear only on cards labelled "inside your receipts", never in totals, limits, Home or Aaj Koto?.
- **Data from real receipts.** The curated lists and the accuracy targets (at least 3 in 4 lines right on first scan, 9 in 10 after a month of fixes, at most 1 in 5 unsure) are set from the owner's real receipts. They are targets to measure, not acceptance promises, until measured.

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

Spending Memory is the fact engine for the Money Habit Loop (§23): the weekly story, Worth it? summaries and occasion funds show its facts. It reports; §23 decides when a fact is worth the user's attention.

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

Phase 1:

- Upcoming payments, listed from recurring entries the user created or confirmed, with due dates and amounts (M4a).
- Remaining budget per category (§6.6, M4b).

Later:

- Expected end-of-month spending.
- A projected balance is not built. Aaj Koto? (§23.5.1) answers the same need with a daily number.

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

Insight wording follows the design rules of §23.2: no shaming, no loss framing, essentials never questioned.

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

The 48-Ghonta List (§23.5.10) is the everyday entry point to the simulator.

---

# 12. Subscription and Forgotten Expense Detection

**Built in M4a (§17).**

Recurring-payment detection (§9.3 C) feeds the dedicated review screen and the fields below.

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

A confirmed bill or subscription is then reminded and recorded through Bill Diyechi? (§23.5.15), which also runs the quarterly "Still using it?" check.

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

The Money Habit Loop adds a Plan section reached from Home (§23.6). The five destinations do not change.

## 14.2 Dashboard layout

Recommended order:

1. Current balance and period selector.
2. Income and expense summary.
3. Quick actions: Add, Voice, Scan.
4. Spending Memory insight.
5. Category breakdown.
6. Recent transactions.

Once the Money Habit Loop is built, today's number sits at the top and one loop card follows the quick actions (§23.6).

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
- Every habit action takes 60 seconds or less and can be skipped at no cost (§23.2).
- No shaming, streaks, badges or comparison with other people (§23.2).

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

Keep the stored currency representation standardized as the ledger's 3-letter code (BDT by default, D-206).

Amount display:

- The symbol is ৳ unless the user picks another in Settings › Currency (D-204). It changes only how amounts look, never a saved amount or the currency code. Grouping and decimals follow the ledger's currency (D-206).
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
- A backup holds every table except a named exclusion list (`installed_models`, `derived_cache` and device-only settings such as model switches). A test fails when a table is in neither list. After a restore, caches and any reminder schedule are rebuilt, and a receipt whose photos are missing still opens.
- Version 1.5: backup and restore are built before reports, and no real ledger data goes on a device before they pass the tests below.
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

### Reset

- Settings → Reset all data deletes everything the app stores on the phone, for good. Language and theme stay, and so do files the user saved outside the app (D-244, 2026-12-24).
- It offers a backup first, then needs a typed word and a last confirmation. The database is emptied in one transaction; if that fails, nothing is deleted.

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

**Target: before any M2 or M3 feature work. May run alongside M1.** Split in version 1.5 into M0-S-A (Android, on the reference phone) and M0-S-i (iOS). M2 on Android may start once M0-S-A is accepted; the iOS release waits for M0-S-i.

M0-S-A also measures: the SQLCipher export used by backup, Home with 20,000 generated transactions, a short llama.rn load, battery use per 10 voice entries, and APK size per CPU type.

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
- Write every entry in the ledger's one currency (D-206).
- Write `merchant_key` on every transaction write.
- Implement encrypted backup, restore and CSV export (§16.4). Version 1.5: backup comes before reports, and no real ledger data goes on a device before backup and restore pass the tests of §16.4.
- Version 1.5: migration 005 widens the schema once for every later phase: `transactions.source` accepts `manual`, `voice`, `receipt`, `reconcile`, `recurring`, `paste`; `action_logs` gains `group_id` and drops its entity-type CHECK; `categories.spend_class` (essential, discretionary, neutral) and `transactions.sphere` are added.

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

## M3b — Receipts and entries, line categories

**Added in version 1.7. After M3 is built; Phase A sessions 5 and 6 of `docs/execution-plan.md`. The parts that need real receipts are finished in Phase B.**

Tasks:

- Migration 009: `transaction_receipts` with the backfill of scanned entries; line positions on `receipt_items` (§8.8).
- Attach and unlink with grouped undo (split was built and later removed, D-270); "Already logged this?"; attach mode of the review; receipts on the detail screen; the receipt screen and Shop sheet.
- Migration 010: parent groups, the three new categories, item kinds, line category source, `item_aliases`, `merchant_aliases`, `budgets` rebuilt for limits (§8.9, §6.6).
- Normaliser, built-in list (starter first, curated from real receipts later), detector layers, shop reader rules path, review grouping and learning.

Acceptance:

- No total, limit or Home figure changes because of a link or an item category.
- Every attach and unlink undoes as a whole; a changed entry is refused.
- Migrations upgrade from version 8 and from an old backup; new tables are covered by the backup test.
- Line categories run under 50 ms for a 40-line receipt without a model, and work with every model switch off.
- The line-category targets of §8.9 are measured on the owner's real receipts (Phase B) and reported.

## M4a — Recurring and bills foundation

**Added in version 1.5. After M1; before M5 and the rest of M4.**

Tasks:

- Implement manual recurring entries (§6.5), with one occurrence row per due date (§23.5.15).
- Implement recurring-payment detection (§9.3 C) and the review screen of §12.
- Implement upcoming payments (§9.3 D).
- Implement income-cycle detection and the hand-set next income date (§23.3).
- Let the user see and change each category's essential / discretionary / neutral class (§23.2 rule 6).
- Implement the derived cache and the ledger version (§23.9), and meet the Home target of §3 with 20,000 generated transactions.

Acceptance:

- Nothing is tracked as recurring until the user confirms it.
- Detection and the income cycle give the expected results on the persona datasets of §18.4.
- The Home target of §3 is met with 20,000 transactions; no Home query scans the whole transactions table.

## M4b — Intelligence and release hardening

**Target: Days 10–12** (named M4 before version 1.5)

Tasks:

- Implement Spending Memory aggregation.
- Implement weekly spending insights.
- Implement basic anomaly detection.
- Implement category and group limits with their alerts (§6.6); in version 1.7 they are built with M3b's groups, ahead of the rest of M4b.
- Implement the category ideas of the Spending Memory (proposed D-111): pace against your usual, budget from your usual, hidden inside one entry, a kind growing.
- Build the helper registry, tool gateway, workflow runner, run journal, startup queue and resume card with rules only (§24).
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

## M5 — Habit loop H1: the daily loop

**After M4a, on Android; may run before M4b (version 1.5).** Order inside the phase: money places, counts and Pocket Check; Bill Diyechi? as in-app cards; Aaj Koto?; pots and Beton Din 60. A sideloaded beta with a handful of users follows before H2.

Tasks:

- Money places and balance snapshots; money on hand.
- Income cycle detection, with a hand-set next income date.
- Pots, allocations and pot links; Beton Din 60.
- Aaj Koto? on Home with its explanation screen.
- Pocket Check with the reconcile source and the Untracked category.
- Bill Diyechi?: due dates per recurring entry, Home card, Paid / different amount / Not this time, linking of already-recorded payments.

Acceptance:

- Every figure opens its working and source records in one tap.
- Allocations always sum to the income; all money is integer poisha.
- With under 14 days of history, Aaj Koto? shows "not enough data yet".
- A skipped or dismissed card changes no data.
- Paid records exactly one entry per due date, with Undo; a payment already recorded is offered for linking, not duplicated; no bill is ever marked paid or linked without the user's tap.
- Money on hand stays correct through a count, a reconcile entry, a later backdated entry and a loan recorded from Pocket Check.
- Each multi-row action (a count with its reconcile entries, Paid, a split) undoes as a whole.
- All copy exists in `en` and `bn` and passes the §23.2 wording rules.
- Everything works with every model switch off.

## M6 — Habit loop H2: reflection and preparation

Tasks:

- Worth it? tagging and category summaries.
- Shaptahik Golpo from Spending Memory facts; fact scoring; `story_log`.
- Nijer Niyom with rolling-count check-in.
- Occasion table, Eid Tohobil, family and giving pots.
- How am I doing screen.
- Optional model call for the weekly story order and for rule text, behind its helper switch in Settings › AI on this phone (§24).

Acceptance:

- A story shows only facts that meet §9.3 E, and none in a week with fewer than three.
- Essentials are never offered for Worth it? or for a rule.
- Occasions are off until the user turns one on; dates are editable.
- A model answer that fails validation or takes over 2 s falls back silently, and the result is still correct.

## M7 — Habit loop H3: the real flows of money

Tasks:

- Baki Khata: parties, lending, borrowing, shop credit, repayments, reminder templates.
- Paste-a-Message with provider templates and the duplicate hash.
- 48-Ghonta List, linked to the What-If simulator.
- Dokan / Ghor sphere and filters.

Acceptance:

- Lending and borrowing never count as expense or income; money on hand stays correct through a full lend and repay cycle.
- The app holds no SMS or contacts permission and reads the clipboard only on the Paste button.
- A pasted amount is accepted only if it appears in the text; the raw text is not stored or logged.
- A wish never appears in any total.

## M8 — Habit loop H4: price and time

Tasks:

- Items, aliases and price points from receipt items; Bazaar Memory card and item history.
- Koto Ghonta? as an opt-in setting.
- Optional model call for item matching.

Acceptance:

- A price claim appears only for a user-confirmed item with 3 or more observations in the same unit.
- Koto Ghonta? is off by default and never shown on essentials.

**Gate exception (v1.1):** M1 may run while M0's iOS build and M0-S are still open, because M1 adds no native code. M2 may not start until M0 and M0-S are accepted.

**Gate exception (v1.5):** M5 may start once M4a is accepted, before M4b. Phase 1 is released on Android first; iOS follows on its own track (M0 iOS, M0-S-i, the iOS OCR engine). M7 (H3) is built before M6 (H2), because it makes money on hand correct for lending and shop credit. The optional local LLM is built after M6, starting with a llama.rn spike on a phone with 6 GB of RAM.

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
- Habit loop (§23): today's number including thin-data and negative cases, income cycle detection for regular and irregular income, allocation sums, Pocket Check gap, bill due dates, usual amount, variable-bill detection and linking of already-recorded payments, occasion targets, rule check-in counts, IOU balances, pasted-message templates, unit-price comparison.
- Habit loop model contract (§23.4): out-of-range indices, unknown ids, spans outside the text and invalid schemas are rejected and fall back.
- Property tests (version 1.5): allocations always sum to the income; every amount is a safe integer; today's number is rounded down to ৳10 and never shown negative; lending then repaying leaves money on hand unchanged; right after a count, money on hand equals the count; shifting every date leaves bill detection unchanged; any model answer ends as one of the supplied options or the model-free result.
- Persona replays: 12 to 24 months of generated ledgers (a salaried worker, an irregular daily earner, a shopkeeper, a student with family money, a household with Eid spending), replayed day by day with a fake clock, with today's number, the chosen card, open bills and story facts kept as expected results.
- A wording check: habit-loop copy in `en` and `bn` contains none of the banned words (missing, wasted, lost, streak and their Bangla equivalents), and notification text has no amount or name.
- Tests run in three time zones: Asia/Dhaka, UTC and one American zone.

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
- Habit loop tables: migrations, backup and restore with pots, snapshots, IOUs and wishes present, and money on hand across reconcile, lend and repay.
- Upgrades from every shipped schema version, with data; `PRAGMA foreign_key_check` and `integrity_check` afterwards.
- Every row a service writes appears in the action log of that action.
- Query plans: no Home or habit-loop query scans the whole transactions table.
- Paid, undo and deleting the entry work together on a bill's due date.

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

Version 1.5 order (owner, 2026-12-10). Steps 1 and 2 are already done on Android; the receipt scanner was brought forward (v1.2 gate exception in §17).

1. Build the foundation and database.
2. Implement receipt scanning and review on Android.
3. Complete manual transaction management, then migration 005, backup, restore and CSV export, then reports (M1).
4. Prove offline speech, OCR, encryption and the performance targets on the Android reference phone (M0-S-A), and accept M3 with real receipts. Runs alongside step 5.
5. Build recurring entries, detection, upcoming payments and the income cycle (M4a).
6. Build the habit loop's first phase on Android (M5).
7. Implement voice transaction entry on Android (M2).
8. Add Spending Memory, budgets, Ask Your Money, and complete security, testing and release hardening (M4b). Release Phase 1 on Android.
9. iOS: build, native spike (M0-S-i), OCR engine, parity. Release on iOS.
10. Habit loop H3 (M7), then H2 (M6).
11. Optional local LLM: spike, import from a GGUF file, first calls if they beat the model-free path (`docs/models.md`).
12. Habit loop H4 (M8).

Version 1.7 (proposed D-140, `docs/execution-plan.md`): before step 8, receipts and entries and line categories with groups and limits (M3b) are built, then the rest of M4b together with the rules-only helper foundation (§24). Work that needs the owner's real receipts (curated lists, measured line-category targets, helper evaluation sets, M3 acceptance) waits until they arrive; everything else comes first.

The application must remain useful even if speech recognition, OCR, or optional local AI is unavailable.

**Final product definition:** PocketLedger is a private, offline-first personal finance application that combines conventional expense tracking with multilingual voice entry, receipt intelligence, and Spending Memory. Its intelligence layer helps users understand spending patterns and upcoming expenses without sending their financial data to external services. After the MVP, the Money Habit Loop (§23) turns that understanding into small weekly habits.

**First coding-agent task:** Inspect the repository, establish the Expo/React Native development environment, and complete M0. Before building any voice or receipt feature, prove that `whisper.rn` can run offline on both target platforms.

---

# 23. Money Habit Loop

**Added in version 1.4. Built in phases H1 to H4 (§23.10). Since version 1.5, H1 starts after M4a, before the rest of Phase 1 is finished; the later phases follow the Phase 1 release (§17).**

## 23.1 Purpose

Sections 9 to 13 make the app an analyst: it reports on money already spent. This section makes it a habit: a short weekly loop of cue, action, reward and reflection that helps people notice their money, plan it before it blurs, and get ready for the costs they can see coming.

The loop:

| Stage | When | Feature | What the user does | Time |
|---|---|---|---|---|
| Plan | Income is saved | Beton Din 60 (§23.5.3) | Confirms a pre-filled split into labelled pots | 60 s |
| Cue | Every morning | Aaj Koto? (§23.5.1) | Glances at one safe-to-spend number | 2 s |
| Action | Once a week | Pocket Check (§23.5.2) | Types cash and wallet balances; the app finds untracked money | 20 s |
| Reward | Next morning | Worth it? (§23.5.5) | Taps yes or no on up to three purchases | 5 s |
| Reflection | End of the week | Shaptahik Golpo (§23.5.8) | Reads three true facts and picks one small rule | 20 s |
| Keep up | A bill is due | Bill Diyechi? (§23.5.15) | Taps Paid; the entry is recorded | 3 s |
| Prepare | 12 weeks before an occasion | Eid Tohobil (§23.5.4) | Accepts a weekly amount learned from last year | 10 s |

Spending Memory (§9) and Ask Your Money (§10) stay as they are. They supply the verified facts the loop shows.

## 23.2 Design rules

These rules apply to every feature in this section. They come from the behavioural evidence summarised in §23.11.

1. **Structure over wording.** A feature must change what the user does or sees at a decision point: a label, a plan made in advance, a lump sum made visible. A clever sentence alone is not a feature.
2. **Seconds, not sessions.** Every loop action finishes in 60 seconds or less with one hand. Each has a skip that costs nothing.
3. **Pre-filled.** The app proposes; the user adjusts and confirms. Nothing is saved without confirmation (AGENTS.md invariant 3).
4. **No shame.** No red numbers for a low balance, no "you lost", no regret totals in taka on Home, no comparison with other people. Words such as "untracked" are used, never "missing" or "wasted".
5. **No fragile streaks.** Progress is a rolling count ("5 of the last 7 days"), never a streak that breaks. There are no badges.
6. **Essentials are exempt.** Health, rent, education, family support and giving are never questioned, reframed or offered for a rule.
7. **Honest numbers.** Every figure follows invariant 6: computed by reviewed code from confirmed records, traceable in one tap, and labelled as an estimate when it is one. Below the minimum history a feature says "not enough data yet".
8. **Opt-in for anything personal.** Occasions, family and giving pots, business mode and hours-of-work framing are off until the user turns them on. Nothing is assumed from religion, family or job.
9. **Pots are labels.** The app never claims money was moved, saved or locked. A pot is a plan the user made, shown next to what actually happened.
10. **Works with no model.** Rule 2 of `docs/models.md`. Nine of the fifteen features use no model at all.

## 23.3 Shared foundations

Phase H1 adds four things the other features build on.

| Concept | Meaning |
|---|---|
| Income event | A confirmed income transaction. Its dates and amounts give the user's income cycle. No new table: read from `transactions` where `type = income` |
| Money place | Where money is held: cash, bKash, Nagad, bank, other. A short user-editable list. Not an account ledger; transactions are not assigned to a place in H1 |
| Balance snapshot | What the user counted in each money place on a date (§23.5.2) |
| Pot | A label for planned money: bills, family, an occasion, giving, personal. An allocation gives a pot an amount from one income event |

**Money on hand** (version 1.5) = the latest balance snapshot total + income − expenses + money borrowed + repayments received − money lent − repayments made + shop credit not yet settled, over the entries confirmed after that snapshot.

- A snapshot records `as_of_date` (the day counted) and `counted_at` (UTC). An entry is after the snapshot when its date is later than `as_of_date`, or it is on that date and was saved after `counted_at`.
- Reconcile entries created by a Pocket Check belong to that check's snapshot and never count as entries after it.
- An entry saved later but dated inside an already counted week is offered against that week's Untracked entry: "Reduce that week's untracked amount by ৳X?". Nothing changes without the user's tap.
- Before the first snapshot it is the balance of §6.1 when an opening balance is set. With neither a snapshot nor an opening balance, features that need it show "not enough data yet". The §6.1 balance does not include lending, borrowing or shop credit and is labelled separately.
- In business mode (§23.5.13) the household figure uses only the household share of each count.

Starting parameters (method version 1, tunable after the beta): a "similar amount" is within ±10%; a monthly interval is 26 to 35 days and a weekly one 6 to 8 days; the irregular-income rule needs at least 4 gaps, otherwise the app asks for the next date; "usual income" is the median of the last 3 income events.

**Next expected income** for regular earners is the usual pay day found from at least 3 income events of similar amount at a monthly or weekly interval. For irregular earners it is a cautious estimate: the 75th percentile of the gaps between past income events (a long gap), with the 25th percentile of amounts where an amount is needed. The average is never used. The user can set the next income date by hand, and a hand-set date always wins.

## 23.4 Model contract for this section

The rules of `docs/models.md` apply in full. This section adds a narrower contract, because the phone's built-in models do not officially support Bangla (checked December 2026) and small models are unreliable at arithmetic and at free-form JSON.

| The model may | The model may never |
|---|---|
| Pick one option from a list the app supplies (a pot, an item, a category, a tone) | Do arithmetic or produce a total, percentage, date or count |
| Return indices or character positions into text the app supplied | Produce a taka figure. Amounts come from the number parser (§7.4) or from stored records |
| Order or select fact cards the app already computed | Write Bangla or Banglish text shown to the user |
| Map a short phrase to a fixed schema of enums and ids | Give advice, explain why, or reason over several steps |

- All user-facing text in this section comes from localisation templates in `en` and `bn` (invariant 9). Model output is never shown as prose.
- Output schemas contain only enums, ids, indices and booleans. Each is validated with Zod; an invalid, slow or missing answer falls back to the model-free path without a message.
- An index or id returned by the model must exist in the list it was given. A character span must lie inside the supplied text.
- At most one model call per user action.
- Since version 1.7 every model call in this table is a registered helper of §24; the Bazaar Memory call is the same helper as §24's same-item matcher.

Model use across the fifteen features:

| Feature | Model call | Model-free path |
|---|---|---|
| Beton Din 60 | Optional: map a spoken or typed phrase to `{pot_id}`; the amount comes from the number parser | Sliders and the amount keypad |
| Bazaar Memory | Match a receipt line to `{item_id}` from a shortlist, or `unknown` | Alias dictionary and fuzzy match, confirmed once by the user |
| Baki Khata | Pick `{tone: warm, neutral, brief}` for a templated reminder | The user picks the tone |
| Shaptahik Golpo | Return `{order: [i, j, k]}` choosing three of the prepared facts | Top three by score |
| Nijer Niyom | Map free text to `{category_id, rule_type}`; the cap comes from the number parser | A three-field picker |
| Paste-a-Message | For an unknown format, return `{kind, counterparty_span, amount_span}` as positions in the pasted text | Provider templates, then manual entry |
| The other nine | None | Not applicable |

## 23.5 Features

Each feature lists its phase, the moment it appears, what it computes, its data and its guardrails. Example wording is illustrative; final copy is written with the `design:ux-copy` rules and localised.

### 23.5.1 Aaj Koto? (today's number). Phase H1

One honest number for today, built for irregular income.

- **Moment:** top of Home, first glance of the day. "Aaj ৳420 porjonto. Bhara ৳9,000 alada rakha ache."
- **Computation:** today's allowance = (money on hand at the start of the day − reserved) ÷ days until the next expected income, in integer poisha, rounded down to ৳10. Reserved counts each bill once: for each pot, the larger of its unspent allocation and the recurring payments linked to it that fall due before the next income, plus recurring payments due in that time that are linked to no pot. Days is at least 1. The number shown is that allowance minus today's confirmed discretionary spending (categories marked discretionary, §23.2 rule 6).
- **Late income:** when the expected income date has passed, the card says income is later than usual and asks for a new date instead of dividing by zero or by a negative number.
- **Range:** between 14 and 60 days of history, or for irregular income, the range is the 25th to 75th percentile of the daily spending rate, or the card shows "at your usual pace this lasts about N days".
- **Thin data:** fewer than 14 days of history or no income event shows "not enough data yet" and what is needed. Between 14 and 60 days, or for irregular income, it shows a range, or "at your usual pace this lasts about 11 days".
- **Explain:** one tap opens the working: each term, its source records and the assumed next income date, which the user can change.
- **Guardrails:** always labelled an estimate. Never red. A zero or negative result reads "Bills and pots are covered first. Nothing spare until [date]" and offers to review pots. It is separate from the balance of §6.1 and never labelled a balance.
- **Data:** none beyond §23.3.

### 23.5.2 Pocket Check. Phase H1

A weekly cash count that finds the money that went unrecorded. This is what keeps every other number true where most spending is cash.

- **Moment:** a card on Home on the user's chosen day (default Friday evening), and from Settings at any time.
- **Flow:** the user types what is in each money place ("Cash ৳1,350, bKash ৳2,100"). The app shows "৳640 went untracked this week" with one-tap chips for the user's most common small categories (for example cha-nasta, rickshaw, baki shodh) and "Don't know".
- **Computation:** gap = previous snapshot total + income − expenses since then − current snapshot total. A chip creates one expense for the gap, or for the part the user assigns, dated today, with `source = reconcile`. "Don't know" creates it in an "Untracked" category. A negative gap (more money than expected) is offered as income or as "money I forgot to count", never saved silently.
- **Lent or on credit:** a "Lent / gave on credit" chip records the gap, or part of it, as money lent to a named party (§23.5.7) rather than as an expense. It is available from H1.
- **Guardrails:** skipping changes nothing and shows no reminder until the next week. The first check only sets the baseline. A gap above 50% of the week's logged spending, or above ৳500 when little was logged, asks the user to recheck the count before saving. The check, its snapshots and its reconcile entries are saved and undone together.
- **Reconcile entries in analysis:** they count in totals, the balance and budgets. They are left out of spending patterns, anomaly baselines, recurring and bill detection, Worth it?, duplicate warnings and the category suggester's training, and are labelled in reports. "Untracked" is a seeded category that cannot be merged into and is not offered in the manual picker.
- **Wallets (2026-12-27, D-262 to D-266):** each money place is a wallet with a running balance: the last count, plus what came in, minus what went out since. An entry can name its wallet (Paid from, Received in); without one it is "Not set". Moving money between wallets is neither income nor spending. The next count corrects every balance. The app never contacts a bank or wallet.
- **Data:** `money_places`, `balance_snapshots`, a `reconcile` value for `transactions.source`, `money_place_id` on entries and debts, `wallet_transfers`.

### 23.5.3 Beton Din 60 (salary-day 60 seconds). Phase H1

The moment money arrives, it is split into labelled pots before it blurs into one balance.

- **Moment:** right after an income transaction is confirmed, for amounts at or above the user's usual income. Smaller incomes show a quiet "Plan this?" link instead.
- **Flow:** one screen, pre-filled: "Bhara + bill ৳14,500 · Barite ৳5,000 · Eid tohobil ৳1,500 · Nijer ৳9,000". The user adjusts with sliders or the keypad and confirms, or taps "Same as last time".
- **Computation:** bills pre-fill from recurring entries due before the next income (§6.5); other pots from the last allocation, scaled to the new amount. Allocations must sum to the income exactly; the remainder goes to the personal pot.
- **During the cycle:** each pot shows planned against actual, using the pot's linked categories or recurring entries. Actual spending is read from transactions; a pot never changes a transaction.
- **Trigger:** "usual income" is the median of the last 3 income events; the screen opens for an income of at least 0.8 times that.
- **Income edits:** if an income's amount changes after it was split, the split is marked out of date and the user is asked to split again; nothing is moved automatically. Deleting the income hides its allocations, and undo brings both back together.
- **Guardrails:** dismissing the screen is allowed and remembered for that income. No pot is created without the user. The copy never says money was saved or moved. A category counts against one pot at most.
- **Data:** `pots`, `pot_allocations`, `pot_links`.

### 23.5.4 Eid Tohobil (seasonal funds). Phase H2

The app remembers what Eid, Qurbani, school admission and Pohela Boishakh cost and starts a fund in time.

- **Moment:** a card about 12 weeks before an occasion the user has turned on. "Last Qurbani cost you ৳38,200. ৳3,200 a week from now covers it."
- **Computation:** last year's cost = spending above the user's baseline in a window around last year's date, shown with its transactions so the user can remove any. Weekly amount = target ÷ weeks left, rounded up to ৳50. With under a year of history the user types a target.
- **Calendar:** a bundled table of occasion dates for the next 10 years (Hijri dates as published estimates, Bangla calendar, common school-fee months). Dates the user edits win. No network lookup. Hijri occasions are matched within ±2 days, because Bangladesh moon sighting can differ from the published estimate; the table has a named maintainer and is refreshed with app updates.
- **Flow:** one tap creates a pot of kind `occasion` with a target and date; Beton Din 60 then includes it.
- **Guardrails:** every occasion is off by default, renameable, and offered only as a neutral list at first use. Users can add their own (a wedding, a trip, Durga Puja, Christmas).
- **Data:** `occasions` (bundled and user rows), `pots.target_minor`, `pots.target_date`.

### 23.5.5 Worth it? (Thik chhilo?). Phase H2

One tap of hindsight on yesterday's spending builds a personal map of what money actually buys the user.

- **Moment:** a small card next morning, or inside the weekly story. Up to three discretionary purchases from the day before, each with two buttons.
- **After 8 tags in a category:** "Restaurant: 4 of 9 felt worth it. Boi: 6 of 6." Shown on the category page and as a candidate fact for the weekly story.
- **Selection:** discretionary categories only (rule 6), largest first, at most three a day, never the same merchant twice in a row.
- **Guardrails:** the summary leads with what was worth it. No taka total of "not worth it" spending appears on Home. The card can be turned off in Settings. Untagged is a normal state, not a gap.
- **Data:** `transaction_tags` (transaction id, worth it yes or no, tagged at). Tags are kept apart from `transactions`, so tagging never conflicts with an open edit or an undo.

### 23.5.6 Bazaar Memory. Phase H4

The user's own inflation, per item, from their own receipts.

- **Moment:** after a receipt is saved. "Dim (dozen): ৳150, up from ৳132 in October. Peyaj is down." An item page shows a small price history.
- **Computation:** unit price = line total ÷ quantity from `receipt_items`, compared as monthly medians. A claim needs 3 or more observations in the same unit and a user-confirmed item match.
- **Matching:** a raw line ("DESHI PEYAJ 1KG") is matched to a known item by alias dictionary and fuzzy match, or by the model call of §23.4. The first match of each alias is confirmed by the user and then remembered.
- **Why:** with prices rising faster than wages, it separates "I bought more" from "it cost more".
- **Guardrails:** no claim on an unconfirmed match. Pack-size changes are treated as a new unit. Works on English receipts first (§8.5).
- **Data:** `items`, `item_aliases`, `price_points`.

### 23.5.7 Baki Khata. Phase H3

Who owes whom, including the tab at the mudi dokan.

- **Moment:** a "Lent / Borrowed / Shop credit" choice on the entry form. "Rafiq ke ৳2,000 dhar" or "dokane baki ৳380". Later a quiet card: "Rafiq, ৳2,000, 6 weeks".
- **Computation:** a running balance per party, with age. Lending and borrowing are not expenses or income; they move money on hand and are shown separately in reports. A repayment closes or reduces the balance. Shop credit becomes an expense on the day of purchase and a payable until settled.
- **Reminder:** "Copy a polite reminder" puts a templated message on the clipboard in the chosen tone. The user pastes it into any messenger.
- **Guardrails:** no contacts permission; names are typed. The app never sends anything. Parties are included in the encrypted backup and never in logs (invariant 10). Cards about people the user owes are shown only to help plan, with no urgency wording.
- **Data:** `parties`, `iou_entries`.

### 23.5.8 Shaptahik Golpo (weekly story). Phase H2

Three true facts, then one choice for next week.

- **Moment:** a card on the user's chosen day (default Friday afternoon). Three swipeable cards, then "Pick one for next week" (§23.5.9).
- **Computation:** Spending Memory (§9.3) produces 8 to 12 candidate facts with verified figures and evidence. Each gets a score from size of change, novelty against the last four stories, and whether it is something the user can act on. Three are shown.
- **Model:** chooses and orders three of the candidates (§23.4). Without a model, the top three by score.
- **Guardrails:** at least one of the three is positive or neutral when one exists. A week with fewer than three facts above the threshold shows no story. Facts follow §9.3 E.
- **Data:** `story_log`.

### 23.5.9 Nijer Niyom (my own rule). Phase H2

One if-then rule the user writes for themselves, for one week.

- **Moment:** at the end of the weekly story, or from Home. "Jodi office-er pore cha-er dokane jai, tahole ৳30-er beshi na."
- **Rule types:** a cap per purchase, a cap per day or week for a category or merchant, or no-spend days for a category. One active rule at a time; it ends after 7 days.
- **Check-in:** "5 of the last 7 days", evaluated from confirmed transactions. At the end: keep it for another week, change it, or drop it.
- **Guardrails:** rule 5 and rule 6 of §23.2. A missed day gets no message. "Start fresh" is always available.
- **Data:** `habit_rules`.

### 23.5.10 48-Ghonta List. Phase H3

Park the want, not the money.

- **Moment:** "Thinking of buying" on the add button. "Headphone ৳3,500" goes on a list with an optional note to self.
- **Two days later:** a card: "Still want it? That is 8 days of Aaj Koto, or the whole Eid fund." Buttons: Bought it (opens the entry form pre-filled), Not now, Remove.
- **Computation:** equivalents come from the user's own daily number and pots. This is the entry point for the What-If simulator (§11), which shows the effect on budgets.
- **Guardrails:** a wish is never a transaction (invariant 6: hypotheticals stay separate). No reminder after the first.
- **Data:** `wishes`.

### 23.5.11 Barir Taka and Zakat earmarks. Phase H2

Money for family and for giving gets its own protected label.

- **Moment:** in Beton Din 60, and a monthly card: "Barite ৳5,000: pathano hoyeche?" with Done / Not yet.
- **Computation:** pots of kind `family` and `giving`. Done links the pot to the matching transaction if one exists, or offers to add it.
- **Zakat:** a giving pot with a target the user types. The app gives no religious ruling and has no nisab table. An optional helper multiplies an amount the user enters by 2.5%.
- **Guardrails:** off by default. Suggested only when the user's own transactions already show a regular family transfer or donation.
- **Data:** reuses `pots`.

### 23.5.12 Paste-a-Message entry. Phase H3

A pasted bKash, Nagad or bank confirmation fills in the entry.

- **Moment:** a Paste button on the entry form, pressed by the user after copying the message.
- **Computation:** provider templates extract amount, counterparty, fee, date and kind (payment, send money, cash out, received). The amount must appear in the pasted text exactly as extracted. Bank messages that write the amount before the word ("Tk. 300 Deposit") are read too; the balance is never taken for the amount, and a printed fee is offered. When up to ten such messages are pasted together, the user picks which one fills the form (D-251). The result is a draft on the normal review form.
- **Model:** only for a format no template matches, returning positions in the text (§23.4).
- **Guardrails:** no SMS permission, no reading of the inbox, no clipboard access except on the button press. The pasted text is discarded after parsing and never logged. The transaction reference is stored only as a hash, to warn about the same message pasted twice. Templates change with app releases.
- **Data:** `transactions.source = paste`, `transactions.external_ref_hash`.

### 23.5.13 Dokan / Ghor split. Phase H3

One switch keeps business money and household money apart, for shopkeepers, drivers, tutors and freelancers.

- **Moment:** turned on in Settings or at onboarding ("I also track a small business"). The entry form then shows a Ghor / Dokan toggle, defaulting to the last used.
- **Computation:** every total, report and query can be filtered by sphere. A weekly line: "Dokan theke ghore nilen ৳6,200" from transfers marked as drawings.
- **Guardrails:** hidden entirely unless turned on. Aaj Koto? uses household money only. This is not accounting software: no stock, no profit statement.
- **Data:** `transactions.sphere` (household, business; default household).

### 23.5.14 Koto Ghonta? (hours of work). Phase H4

A price shown as hours of the user's own work.

- **Moment:** opt-in. On wishes and on discretionary purchases above a threshold the user sets: "৳3,500 = about 2 din-er kaj".
- **Computation:** amount ÷ an hourly or daily rate the user types, or one derived from confirmed income and working days the user enters.
- **Guardrails:** off by default. Never on essentials (rule 6). No research trial supports this framing, so it stays a preference, not a default.
- **Data:** two `settings` values.

### 23.5.15 Bill Diyechi? (bill paid?). Phase H1

The app finds regular bills and subscriptions, reminds the user before each is due, and records the payment in one tap when the user says it is paid.

- **Finding them:** recurring-payment detection (§9.3 C, §12) proposes bills from the user's history: same `merchant_key` or category, similar amount, a steady interval, at least 3 occurrences. "This looks like your internet bill, about ৳1,200 around the 5th. Track it?" Nothing is tracked until the user confirms, and the user can add a bill by hand (§6.5).
- **Moment:** a card on Home from 3 days before the due date (the lead time is a setting per bill), and an optional local notification (§23.7). "Internet bill, about ৳1,200, due Thursday."
- **Paid:** the card has three buttons.
  - **Paid** records an expense with the bill's usual amount, category and payee, dated today, with `source = recurring`, and shows an 8-second Undo. The tap is the user's confirmation (invariant 3).
  - **Paid, different amount** opens the amount keypad first. It is the default button for bills marked as variable (electricity, gas, mobile top-up), where the usual amount is only a suggestion.
  - **Not this time** marks that due date as skipped. No entry is made.
- **Already recorded:** if a confirmed transaction matching the bill (payee or category, amount within 10% of the usual amount, or within the last 6 payments' range for a variable bill, within 5 days of the due date) already exists, the card asks "Looks paid on the 4th?" with Yes / No. Yes links it; the app never links it alone and never creates a second entry. The duplicate warning of §5 still applies.
- **Overdue:** an open bill stays as a quiet line under Upcoming with its age. One reminder on the due date, one 3 days later, then none.
- **Computation:** the usual amount is the median of the last 6 payments; a bill is variable when those payments differ by more than 10%. The next due date follows the confirmed frequency. Open and upcoming bills feed Aaj Koto? (§23.5.1) and Beton Din 60 (§23.5.3).
- **Subscriptions check:** once a quarter the Plan section lists confirmed subscriptions with their yearly cost ("Netflix: ৳800 a month, ৳9,600 a year") and a "Still using it?" Yes / No. No only marks the bill as ended in the app; the app cannot cancel anything and says so.
- **Model:** none. Detection is statistics; wording is templated.
- **Due dates:** each due date is one occurrence row, unique per bill and date, in state open, paid, skipped or lapsed. Rows are created only up to today plus the lead time. After a long absence only the latest due date is open; older ones are stored as lapsed, never as paid. `amount_minor` on the bill stays the expected amount the user set; the usual amount and the next due date are derived from the occurrences.
- **Paid, safely:** Paid changes the occurrence from open to paid and inserts the entry in one transaction, with the entry's id made when the card is built, so a second tap writes nothing. Undo, or deleting that entry, reopens the occurrence in the same transaction.
- **Guardrails:** the app never pays, never marks a bill paid by itself, and never records or links an entry without the tap. Notification text never carries an amount, a payee or a category (§23.7).
- **Evidence:** reminders naming a specific obligation work where generic ones do not (Karlan et al., §23.11); one-tap recording removes the main reason recurring spending goes unlogged.
- **Data:** `recurring_expenses` gains `is_variable`, `remind_days_before`, `ended_at`; new `recurring_occurrences` (recurring id, due date, state open / paid / skipped / lapsed, transaction id; unique per bill and date, and per transaction); `transactions.source` value `recurring`.

## 23.6 Home and navigation

- Home order becomes: today's number (when available), balance and period selector, quick actions, one loop card, Spending Memory insight, category breakdown, recent transactions (§14.2).
- At most one loop card is shown at a time. Priority: a bill due or overdue, Beton Din 60, Pocket Check, weekly story, occasion fund, Worth it?, then others. A dismissed card does not return that day.
- Pots, Baki Khata, wishes and "How am I doing" live under a Plan section reached from Home. The five primary destinations of §14.1 do not change.
- Motion follows the owner's direction: quick, clean transitions, reduce-motion respected.

## 23.7 Reminders

- Loop cards appear in the app when it is opened. This is the default and needs no permission.
- Local notifications are optional and off by default: at most two a week (Pocket Check and the weekly story), plus bill reminders (§23.5.15) and occasion and pot reminders the user sets. They are scheduled on the device and need no network. The text never contains an amount, a name or a category, because it shows on the lock screen.
- Adding a notification library is a dependency decision under AGENTS.md §4. Until then, cards only, and H1 ships with cards. The decision checks that the library adds no network code path or permission to the release build, how it asks for `POST_NOTIFICATIONS`, and that it uses inexact alarms. Paid, Not this time, deleting an entry and a restore cancel or rebuild the schedule.

## 23.8 How am I doing

A private screen with five signals, computed on the device and shown only to the user. Nothing is collected (invariant 1).

1. Coverage: the Pocket Check gap as a share of weekly spending.
2. Planning: share of income events split into pots within 24 hours.
3. Preparedness: share of an occasion target planned four weeks before its date.
4. Worth-it rate: share of tagged discretionary spending marked worth it.
5. Runway: days of spending covered at the lowest point of each income cycle.

Each shows a trend over the last 8 weeks or 3 cycles, with no score, grade or comparison with other people.

## 23.9 Data

New tables and columns, added by migration in the phase that first needs them. Column-level detail goes in `docs/database.md` when each is built. Amounts are integer poisha (`*_minor`). All of it is in the encrypted database and the backup, except `derived_cache`, which is rebuilt.

| Table or column | Phase | Purpose |
|---|---|---|
| `money_places` | H1 | Cash, bKash, Nagad, bank, other; user-editable |
| `balance_snapshots` | H1 | Counted amount per money place, with `as_of_date` and `counted_at`; reconcile entries link to their snapshot |
| `pots` | H1 | Label, kind (bills, family, giving, occasion, personal, custom), optional target and date |
| `pot_allocations` | H1 | Amount from one income transaction to one pot; unique per income and pot |
| `pot_links` | H1 | Categories or recurring entries whose spending counts against a pot; a category links to one pot at most |
| `transactions.source` | M1 (migration 005) | Values `reconcile`, `recurring`, `paste` allowed from the start, so the table is rebuilt once |
| `action_logs.group_id` | M1 (migration 005) | A multi-row action (a count, Paid, a split) is undone as a group, all or nothing |
| `categories.spend_class` | M1 (migration 005) | Essential, discretionary or neutral (§23.2 rule 6); Housing, Utilities, Healthcare, Education and Family seeded essential |
| `transactions.sphere` | M1 (migration 005) | Household or business; used from H3 |
| `ledger_version` setting, `derived_cache` | M4a | Cached income cycle, bill candidates, baselines and story facts; cleared on a write or a new day; not in backups |
| `loop_card_state` | H1 | Card dismissals per day or per income; settings `nextIncomeDate`, `pocketCheckDay` |
| `recurring_expenses` columns, `recurring_occurrences` | M4a, H1 | Bill Diyechi?: variable flag, reminder lead time, `ended_at`; one row per due date, unique per bill and date; the usual amount is derived |
| `occasions` | H2 | Bundled and user occasions with dates |
| `transaction_tags` | H2 | Worth it? tag, kept apart from `transactions` |
| `story_log` | H2 | Facts shown each week and the rule chosen |
| `habit_rules` | H2 | The user's weekly rule |
| `transactions.money_place_id`, `iou_entries.money_place_id`, `wallet_transfers` | Migration 015 | The wallet of an entry or debt, and moves between wallets |
| `parties`, `iou_entries` | H3 | People and shops; lent, borrowed, shop credit, repayments |
| `wishes` | H3 | 48-hour list |
| `transactions.external_ref_hash` | H3 | Duplicate warning for pasted messages |
| `item_aliases` | M3b (migration 010, version 1.7) | Learned line names → category and item kind; a nullable `item_id` is filled by Bazaar Memory in H4 (proposed D-141) |
| `items`, `price_points` | H4 | Bazaar Memory |

## 23.10 Phases

The habit layer follows the Phase 1 MVP. Each phase is usable on its own and has its own acceptance in §17.

| Phase | Milestone | Features | Depends on |
|---|---|---|---|
| H1: the daily loop | M5 | Aaj Koto?, Pocket Check, Beton Din 60, Bill Diyechi?, pots and money places | M1 (ledger), M4a (recurring entries, detection, upcoming payments, income cycle) |
| H2: reflection and preparation | M6 | Worth it?, Shaptahik Golpo, Nijer Niyom, Eid Tohobil, Barir Taka and Zakat, How am I doing | H1, Spending Memory (M4b). Built after H3 (§17) |
| H3: the real flows of money | M7 | Baki Khata, Paste-a-Message, 48-Ghonta List, Dokan / Ghor | H1 |
| H4: price and time | M8 | Bazaar Memory, Koto Ghonta? | Receipt items (M3), H3 for wishes |

Model calls are added last in each phase, behind their helper switch in Settings › AI on this phone (§24), after the model-free path is accepted.

## 23.11 Evidence basis

Researched 2026-12-09. Effects of nudges on money behaviour are small once publication bias is corrected (Maier et al., PNAS 2022), so the design relies on mechanisms with field evidence and treats the rest as low-cost experiments.

| Mechanism | Evidence | Used in |
|---|---|---|
| Labelled money | Dupas and Robinson (Kenya): a labelled box raised health saving; a lock added nothing. Soman and Cheema (India): partitioned envelopes raised saving | Pots, Beton Din 60, Barir Taka |
| Deciding before money arrives | Ashraf, Karlan and Yin (SEED); Thaler and Benartzi (Save More Tomorrow) | Beton Din 60, Eid Tohobil |
| Goal-specific reminders | Karlan, McConnell, Mullainathan and Zinman: reminders naming the goal worked, generic ones did not | Eid Tohobil, Bill Diyechi?, pot reminders |
| Daily reframing | Hershfield, Shu and Benartzi | Aaj Koto? |
| Opportunity-cost reminder | Frederick et al. (lab only) | 48-Ghonta List |
| Rules of thumb | Drexler, Fischer and Schoar: simple rules beat accounting training | Dokan / Ghor, Nijer Niyom |
| Broken streaks harm engagement | Silverman and Barasch | Design rule 5 |
| Person-to-person flows dominate | Hrishipara financial diaries; Portfolios of the Poor | Baki Khata, Pocket Check |
| No trial found | Regret tagging; hours-of-work framing | Worth it?, Koto Ghonta? (kept small and optional) |

Rejected, and not to be added without a new decision: daily logging streaks and badges, virtual round-ups, a chatty or roasting persona, peer comparison, loss-framed alerts, automatic SMS reading, and a shared mess meal-rate splitter (it needs several users and sync).

---

# 24. On-device helpers and workflows (version 1.7)

Added from the 2026-12-10 design (decisions D-124 to D-139, proposed unless marked). It organises every on-device AI part under one set of rules, keeping §23.4 and `docs/models.md`.

- **The app is the agent; the model is a picker.** Each "agent" is a **helper** registered in code with a manifest: purpose, what it reads, what it may suggest, its Zod output, its rules path, its budget, its languages and its gate. No helper can be added from a file or settings. A helper with a model makes at most one small call that returns an index, an id, spans or an order from what it was given; anything else falls back to the rules answer silently.
- **Tool gateway.** Helpers reach app data only through narrow listed reads (such as the receipt's header lines or 3 shortlisted entries) and give back suggestions only. Never: writing records, SQL, sums or amounts, Bangla text for the user, the whole ledger, the network. The model never chooses a tool or a step.
- **Helpers in the plan.** Shop and category reader, unsure line labeller, "Already logged this?" matcher, limit from words, same-item matcher, messy note to drafts, pasted message reader, card orderer, the category suggester and the §23.4 calls.
- **Workflows.** Fixed chains run by the app: Receipt to entry, Salary day, Bills check, Quick note, New month, Weekly story. They can be switched off, not edited. Custom workflows come in a later version (owner). Triggers are foreground events only; nothing runs while the app is closed.
- **Switches.** A master "Use AI helpers" switch; per helper on/off and "Model when ready / Rules only". With every switch off the app works by hand exactly as before.
- **Resource governor** (session 9). Before each model step the app uses rules instead when the battery is under the user's cut-off and not charging (a setting, 5% to 50%, default 15%, owner), Battery Saver is on, the phone is hot, or free memory is under the model's measured peak × 1.25. The phone profile gauges are shown only when "Show phone details" is turned on (off by default, owner).
- **Startup and resume.** After unlock a fixed queue runs with rules only (§3 startup row); no model loads at startup. A run journal keeps ids and status after each step, is not backed up and is cleared after 7 days; a run the user started and that was interrupted offers Continue or Discard on Home.
- **Gate.** A helper's model path ships only after it beats its rules path by 10 points on a test set built from real receipts or entries (D-59, D-122).
- **Settings.** Settings › AI on this phone (master switch, phone check, built-in, import from a .gguf file with its comparison, version 1.8), then Helpers, then Workflows. This replaces the "AI models" screen name; the install flow is in `docs/models.md`.

---

# Appendix A — Revision history

## 1.11 — 2026-12-27

The owner asked for the widgets on the iPhone. Decisions D-267 and D-268 in `docs/plan.md`.

| Section | Change | Decided by |
|---|---|---|
| §2.1 | Home screen widgets added for the iPhone | Owner |

## 1.10 — 2026-12-25

The owner asked for receipt reading on the iPhone. Decision D-243 in `docs/plan.md`.

| Section | Change | Decided by |
|---|---|---|
| §3 constraint 11, §8.6 | iOS reads receipts with Apple Vision; ML Kit stays out of the iOS app | Owner |

## 1.9 — 2026-12-23

The owner asked for home screen widgets, ahead of the close of P3, and for a currency symbol setting. Decisions D-198 to D-204 in `docs/plan.md`.

| Section | Change | Decided by |
|---|---|---|
| §2.1 | Home screen widgets added for Android | Owner |
| §6.6, §23.2 | Unchanged: limits and the habit loop stay never red. The Today widget's income bar is the one exception, green to amber to red | Owner (D-200) |
| §16.4 | Reset all data added to Settings (D-244, 2026-12-24) | Owner |
| §15 amount display | The currency symbol can be changed in Settings; the ledger's currency can be changed separately, with a warning (D-206 to D-209) | Owner |

## 1.8 — 2026-12-13

The owner chose not to ship a model with the app and asked for loading local models from GGUF files. Decisions D-178 to D-181 in `docs/plan.md`.

| Section | Change | Decided by |
|---|---|---|
| §3 constraint 10 | The local LLM is never bundled; the user imports a GGUF file already on the phone, after a header check, a device check with the expected resource use, confirmation, a check of the copy and the 10-second check. The compiled-in catalog and SHA-256 gate are replaced by these checks | Owner (no bundled model, import from GGUF); checks proposed (D-178, D-180) |
| §22 item 11 | "catalog and import" becomes "import from a GGUF file" | Owner |
| §24 Settings | "import" is now Choose a .gguf file, comparison and Import and check; one imported model at a time | Proposed (D-178) |

## 1.7 — 2026-12-10

Three designs of 2026-12-10 joined to the plan: receipts and entries, auto categories with parent groups, limits and the shop reader, and on-device helpers and workflows. Decisions D-91 to D-143 in `docs/plan.md` hold the details; most are proposed and waiting for the owner. Conflicts with earlier text are listed in `docs/plan.md` §9.

| Section | Change | Decided by |
|---|---|---|
| §2.1, §3, §17 M6, §23.10 | "Settings → AI models" becomes "Settings › AI on this phone"; startup queue target added to §3 | Proposed (D-133, D-137) |
| §5.3, §5.4, §5.6 | Receipts and entries many to many; new line columns; budgets widened; new tables | Owner asked for many-to-many; detail proposed (D-91, D-100, D-105, D-106, D-142) |
| §6.6 | Budgets become category or group limits, monthly or weekly, with calm alerts; levels not yet confirmed | Proposed (D-113 to D-118) |
| §8.4, §8.8 | "Already logged this?", attach, receipt screen | Proposed (D-91 to D-102) |
| §8.8, §8.9 | One receipt is one entry, counted by its items; split removed | Owner (D-270) |
| §5.3, §6.2 | Items with categories on entries typed by hand; suggestions from items bought before | Owner (request); detail default (D-271 to D-273) |
| §8.9 | Seven parent groups, three new categories, line categories, shop reader | Owner (groups, categories, keep as one); rest proposed (D-103 to D-123) |
| §17 M3b, M4b; §22 | New milestone M3b; M4b gains limits, category ideas and the helper foundation; phased order with receipt-dependent work after the receipts | Proposed (D-140) |
| §23.4, §23.9 | Model calls become helpers; `item_aliases` moves to migration 010 | Proposed (D-124, D-141) |
| §24 | On-device helpers and workflows | Owner (built-in workflows first, battery cut-off setting, phone details off by default); rest proposed |

## 1.6 — 2026-12-09

The owner asked for research on making receipt scanning smoother, then chose to build recommendations 1 to 11 in one session. Decisions D-63 to D-68 in `docs/plan.md` hold the details.

| Section | Change | Decided by |
|---|---|---|
| §23.5.2, §23.9 | Wallets with a running balance, the wallet of an entry, moves between wallets (2026-12-27, D-262 to D-266) | Owner; details default |
| §8.7 | Scanning no longer starts at once: Start, or one second of holding still. Movable frame, photo strip with missing parts, retake, remove and crop for one photo, Scan again (2026-12-27, D-252, D-253) | Owner; details default |
| §8.7 | Every line keeps a place on a saved photo; a clean reading of a row replaces a garbled one (2026-12-27, D-254) | Owner; details default |
| §8.7 | Rows on curved paper, joins that step over a row, and the part above a scan started too low (2026-12-27, D-258) | Owner; details default |
| §3 constraint 4 | Only the Latin and Devanagari recognizers are bundled; the Play-services document scanner is switched off | Owner (session pick); default (detail) |
| §8.7 | Scanning starts by itself; steadiness gate and capture size; hint hold, ribbon, haptics, throttled announcements; light prompt; 0.6 s before the review opens, with Keep scanning; launcher shortcut | Owner (session pick); default (detail) |
| §8.4 | Ready state and one-tap save; needs-a-look list with the photo strip; quick fixes on tap with undo; date chips and picker; category chips; inline duplicate notice; save with Undo instead of leaving for the list | Owner (session pick); default (detail) |
| §8.5 | Lines that look like misread Bengali are marked; Bangla digits are read | Owner (session pick); default (detail) |

## 1.5 — 2026-12-10

An independent architecture review of version 1.4 and the plan (local-first mobile, on-device AI) found ordering, data-model and budget problems. The owner adopted all of its proposals. Decisions D-43 to D-61 in `docs/plan.md` hold the details.

| Section | Change | Decided by |
|---|---|---|
| §17, §22 | Native spike split into Android and iOS parts; M4 split into M4a (recurring and bills foundation) and M4b; H1 after M4a and before M4b, on Android; H3 before H2; LLM after M6; Android released first; "Phase 1.5" retired | Owner |
| §2.2, §6.5, §9.3 D, §12 | Recurring entries, detection, the §12 review screen and upcoming payments move to M4a. A projected balance is replaced by Aaj Koto? | Owner |
| §17 M1, §16.4 | Backup and restore before reports; no real data on a device before they pass; migration 005 widens the schema once; backups cover every table but a named list | Owner |
| §3 | Reference phone; Home, whole-app memory, LLM and background targets; memory measured as PSS | Owner |
| §23.3 | Money on hand includes lending, borrowing and shop credit; snapshot timing; reconcile entries belong to their count; starting parameters | Owner |
| §23.5.1 | Each bill reserved once; at least 1 day; late income; the range defined | Owner |
| §23.5.2 | "Lent / gave on credit" chip in H1; reconcile entries left out of analysis; check undone as a whole | Owner |
| §23.5.3, §23.5.4, §23.5.5 | Trigger and income edits; Hijri window; Worth it? tags in their own table | Owner |
| §23.5.15, §23.7 | One row per due date; Paid idempotent; an already-recorded payment is offered, not linked; no amount or payee in any notification | Owner |
| §23.9, §18 | Migration 005 columns, essentials class, grouped undo, derived cache, card state; property tests, persona replays, wording check, time zones, query plans | Owner |

## 1.4 — 2026-12-10

The owner asked for the AI layer to be revamped around ideas that make people care about their spending and outcomes and improve their money habits, using small on-device models. Fourteen ideas were researched and the owner chose to specify all of them, in phases. The owner added a fifteenth: find regular bills and subscriptions, remind the user to pay, and record the payment when the user says it is paid.

| Section | Change | Decided by |
|---|---|---|
| §23 (new) | Money Habit Loop: design rules, shared foundations, model contract, fifteen features, reminders, data, phases H1 to H4, evidence basis | Owner (all fourteen researched ideas, phased, plus Bill Diyechi?); design by the development team |
| §6.5, §12, §23.5.15 | Bill Diyechi?: reminders for confirmed recurring bills; "Paid" records the entry in one tap; each due date is tracked as paid, skipped or open | Owner (feature); default (rules) |
| §1, §2.1, §2.2 | Habit principle and differentiator; the loop is outside Phase 1; SMS reading, contacts, sending messages, peer comparison, streaks and badges are never in scope | Owner (direction); default (exclusions) |
| §3 | Layer roles: capture, fact engine, habit loop, optional model. The model picks, matches and orders only | Default, following D-38 |
| §9, §11, §14 | Spending Memory feeds the loop; 48-Ghonta List leads into the simulator; Home and navigation notes | Default |
| §17, §18 | Milestones M5 to M8 with acceptance; habit loop tests | Default |

## 1.3 amendment — 2026-12-10

The owner asked for model providers with on-demand activation of LLM features, a check of the model and the phone's capacity, a comparison of resource use before installing, and the user's confirmation. The owner kept the offline promise and dropped text-to-speech.

| Section | Change | Decided by |
|---|---|---|
| §2.1 | New row: local models (LLM), P1, off by default | Owner |
| §3 constraint 10 | Widened from the speech model to every model; catalog, checksum, device check and confirmation required | Owner (feature); default (checks) |
| §2.2, §3 constraint 9 | Unchanged: the browser downloads, the app imports; no `INTERNET` permission (D-35) | Owner |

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
| Header, §5 | One currency per ledger, BDT by default; the user can change it (D-206, 2026-12-24) | Owner |
| §2.1 | Banglish defined; rows for budgets, recurring entries, backup and network permission updated | Owner (budgets, backup, network); default (rest) |
| §2.2 | Excluded: multi-currency, cash-flow forecast, CSV import, network requests by the app | Owner (forecast, network); default (rest) |
| §3 | OCR engine per platform; constraints 8 to 11; non-functional targets | Owner (network block); default (targets) |
| §5.1 | `notes` and `merchant_key` added; merchant key rule | Default |
| §5.3, §5.4 | No receipt drafts; one source for category totals (since D-270 the view `category_spending`); line total never recomputed | Default |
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
