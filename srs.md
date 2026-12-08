# PocketLedger
## Product Requirements & Technical Implementation Specification
**Version:** 1.0  
**Status:** Developer handoff — Phase 1 MVP  
**Platform:** Android and iOS  
**Architecture:** Offline-first, local-only, AI-assisted personal expense tracker  
**Primary languages:** Bangla, English, Banglish  
**Currency:** BDT (৳), with extensible currency support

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
| Receipt scanning | Camera/gallery, OCR, editable extracted data | P0 |
| Receipt items | Merchant, item names, quantities, prices, totals | P0 |
| Reports | Weekly/monthly spending and category breakdown | P0 |
| Financial query | Basic natural-language financial questions | P1 |
| Recurring expenses | Basic recurring payment identification | P1 |
| Spending Memory | Basic patterns and weekly insights | P1 |
| Data management | Local backup, CSV export and restore | P0 |
| Localization | Bangla and English UI | P0 |
| Privacy | Local-only storage and offline operation | P0 |

P0 features are required for the first usable release. P1 features should be architected from the beginning and implemented after the core transaction workflows are stable.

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
| Receipt OCR | @react-native-ml-kit/text-recognition | Native OCR |
| Camera | expo-camera | Receipt capture |
| Gallery | expo-image-picker | Image selection |
| Image processing | expo-image-manipulator | Resize, crop, compression |
| Secure storage | expo-secure-store | Encryption key storage |
| Unit testing | Jest | Business logic tests |
| UI automation | Maestro | Device workflow tests |

### Important implementation constraints

1. Use Expo development builds, not Expo Go, because native speech and OCR integrations require native modules.
2. Start with a small `whisper.rn` integration spike on both Android and iOS before implementing the complete application.
3. Benchmark multilingual Whisper model variants on representative low- and mid-range devices.
4. ML Kit Text Recognition v2 does not support Bengali script. Phase 1 receipt OCR must therefore prioritize English/Latin-script receipts.
5. Bengali-script receipt OCR is a separate research and implementation task. Evaluate Tesseract or PaddleOCR through actual mobile device benchmarks before selecting an implementation.
6. Avoid adding Drizzle ORM in the MVP. Use SQLite repositories and prepared statements directly to reduce dependency and integration overhead.
7. Verify all native package compatibility, maintenance status, licensing, and build requirements before implementation.

### AI architecture decision

Use a hybrid architecture:

- Deterministic parsing for transaction extraction.
- Offline Whisper for speech-to-text.
- Rule-based receipt parsing after OCR.
- Statistical calculations for financial insights.
- Optional local LLM integration through a replaceable interface.

The local LLM is not a Phase 1 dependency. It must never directly write transactions or independently determine financial totals.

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

## 5.1 Transactions

| Field | Type | Description |
|---|---|---|
| id | TEXT | UUID |
| type | TEXT | income / expense |
| amount_minor | INTEGER | Amount in poisha |
| currency | TEXT | BDT |
| category_id | TEXT | Category reference |
| merchant | TEXT | Merchant or recipient |
| description | TEXT | Transaction description |
| transaction_date | TEXT | Local transaction date |
| source | TEXT | manual / voice / receipt |
| receipt_id | TEXT | Optional receipt reference |
| created_at | TEXT | UTC timestamp |
| updated_at | TEXT | UTC timestamp |
| deleted_at | TEXT | Soft deletion timestamp |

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
| total_minor | INTEGER | Final total |
| image_path | TEXT | Private local image path |
| ocr_status | TEXT | pending / completed / failed |
| created_at | TEXT | Timestamp |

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

## Database requirements

- Enable SQLite foreign keys.
- Use prepared statements.
- Use database migrations.
- Use atomic transactions for multi-record operations.
- Add indexes for transaction date, category, merchant, and deletion status.
- Use soft deletion where undo is supported.
- Store UTC timestamps and local transaction dates separately.
- Prevent duplicate transaction creation during retry operations.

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

Do not confuse cash balance with income minus expenses unless the user has configured an opening balance. Clearly define the balance calculation.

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

## 6.4 Reports

Provide:

- Daily, weekly, and monthly totals.
- Income versus expense comparison.
- Category-wise spending.
- Spending trends.
- Month-over-month comparisons.
- Exportable reports.

All calculations must use integer minor currency units.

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

Phase 1 can provide manual recurring expense configuration. Automatic detection belongs to Spending Memory.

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
  "confidence": 0.94,
  "missing_fields": []
}
```

The example date is illustrative; use the device's current local date at runtime.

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

---

# 8. Supermarket Receipt Scanning

Receipt scanning should support camera capture and gallery import.

## 8.1 Pipeline

```text
Camera / Gallery
      │
      ▼
Image Validation
      │
      ▼
Crop / Resize / Enhancement
      │
      ▼
ML Kit OCR
      │
      ▼
OCR Text + Bounding Boxes
      │
      ▼
Line Grouping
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
- Grand total.

## 8.3 Validation

Check:

- Sum of line totals.
- Subtotal.
- Tax.
- Discounts.
- Grand total.

Expected reconciliation:

`Subtotal + Tax - Discount = Grand Total`

Allow a configurable tolerance for rounding or receipt-specific adjustments.

Never silently change the extracted grand total to force reconciliation.

If the receipt cannot be parsed confidently, display the raw OCR text and allow manual correction.

## 8.4 Receipt UX

The user must be able to:

- Retake or select another image.
- Edit merchant.
- Edit receipt date.
- Edit item names.
- Edit quantities.
- Edit item prices.
- Add/remove items.
- Edit subtotal, tax, discount, and total.
- Confirm and save.

## 8.5 Bengali OCR limitation

Phase 1 should prioritize English/Latin-script receipts because the selected ML Kit text recognition solution does not support Bengali script.

Do not advertise full Bengali receipt OCR support until a Bengali OCR engine has been evaluated on actual supermarket receipts and representative devices.

Keep the OCR provider behind an abstraction so another engine can be added without rewriting receipt workflows.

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

### D. Cash-flow forecasting

Estimate:

- Expected recurring expenses.
- Upcoming bills.
- Expected end-of-month spending.
- Remaining budget.

Forecasts must communicate uncertainty and should not be presented as guaranteed balances.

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
  "confidence": 0.92
}
```

Use localization templates for Bangla and English.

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

Acceptance:

- Android build succeeds.
- iOS build succeeds.
- Database initializes correctly.
- Migrations execute.
- Application launches without network connectivity.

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

Acceptance:

- Manual transaction CRUD works.
- Totals are mathematically correct.
- Data persists after restart.
- No duplicate transaction creation.
- Undo restores supported changes.

## M2 — Voice expense entry

**Target: Days 4–6**

Tasks:

- Complete `whisper.rn` integration spike.
- Configure microphone permission.
- Implement audio recording.
- Integrate offline speech recognition.
- Install and load selected speech model.
- Implement Bangla/English/Banglish normalization.
- Implement deterministic intent parser.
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
- Implement OCR line grouping.
- Implement merchant and item extraction.
- Implement total reconciliation.
- Implement receipt review UI.
- Store receipt and transaction atomically.

Acceptance:

- English/Latin-script receipt extraction works.
- User can edit OCR results.
- Incorrect totals are flagged.
- Receipt and transaction records remain consistent.
- Bengali-script limitations are communicated.

## M4 — Intelligence and release hardening

**Target: Days 10–12**

Tasks:

- Implement Spending Memory aggregation.
- Implement weekly spending insights.
- Implement basic anomaly detection.
- Implement recurring expense detection.
- Implement basic financial query intents.
- Verify encryption.
- Test backup and restore.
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
- Receipt line parsing.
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
- 30 representative receipt images.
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
8. Users can scan and review supported receipts.
9. Receipt totals remain editable.
10. Receipt arithmetic inconsistencies are flagged.
11. Weekly and monthly summaries work.
12. Basic Spending Memory insights are generated from actual transaction history.
13. Financial queries use validated, deterministic calculations.
14. Data remains local.
15. Android and iOS builds pass smoke tests.
16. No external AI API is required.
17. No transaction is saved directly from unvalidated AI output.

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

Do not start the next milestone until the current milestone's acceptance criteria are met.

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
2. Complete manual transaction management.
3. Complete dashboard and reporting.
4. Prove offline speech integration on Android and iOS.
5. Implement voice transaction entry.
6. Implement receipt scanning and review.
7. Add Spending Memory analytics.
8. Add basic Ask Your Money queries.
9. Complete security, testing, and release hardening.

The application must remain useful even if speech recognition, OCR, or optional local AI is unavailable.

**Final product definition:** PocketLedger is a private, offline-first personal finance application that combines conventional expense tracking with multilingual voice entry, receipt intelligence, and Spending Memory. Its intelligence layer helps users understand spending patterns and upcoming expenses without sending their financial data to external services.

**First coding-agent task:** Inspect the repository, establish the Expo/React Native development environment, and complete M0. Before building the rest of the application, prove that `whisper.rn` can run offline on both target platforms.
