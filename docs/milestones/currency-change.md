# Changing the currency (2026-12-24)

Owner request: set or update the currency and symbol, with a warning when a conversion is needed or existing data must be reset. The symbol came first (D-204). This is the rest: decisions D-206 to D-209. No migration, permission or library.

**Status: built and checked with unit and integration tests, including the encrypted copy on SQLCipher. `e2e:currency-change` and `e2e:currency` pass on the Android 16 emulator (2026-12-24). `e2e:currency` first failed on beta 0.5.0, where "Your own" left its field under the keyboard; `KeyboardScrollView` fixes that. No phone or iOS run yet.**

## What it does

- **Settings › Currency › Change currency** lists 15 currencies. With nothing saved the change happens at once.
- **With amounts saved** it warns first and shows each choice on the user's own latest entry:
  - *Convert the amounts* at one typed rate, "1 USD = 122.50 BDT" or the other way round, with a preview.
  - *Keep the same numbers*: only the currency changes.
  - *Start fresh*: erases everything with an amount, after a tick, with a link to make a backup first.
- **Go back** restores the ledger exactly as it was, for 7 days.
- Pasted taka messages, receipts with another currency's mark and backups in another currency say so instead of mixing currencies.

## How it stays correct

- `src/db/amount-columns.ts` lists the 20 amount columns in 13 tables. A test compares it with the real schema.
- `src/domain/money/convert.ts` converts with BigInt. `convert-ledger.ts` names the rows that need a cent more or less so that sums hold.
- `src/services/currency-service.ts`: copy, then one transaction that first checks `ledger_version`, so nothing saved in between is lost.
- `src/services/expo-safety-vault.ts`: copy in documents, key in secure storage.

## Tests

- `tests/unit/convert.test.ts`: rates, rounding, exactness, leftover cents.
- `tests/integration/currency-change.test.ts`: every column at five rates; receipts, shared receipts, debts, Pocket Check and split still add up; 20,000 entries in under 5 seconds on a computer; a failure halfway changes nothing; Go back gives an identical ledger; start fresh leaves no amount; taka and dollar backups restore in their own currency.
- `tests/unit/receipt-currency-mark.test.ts`, `receipt-parse.test.ts`: other marks beside amounts.

## Still to check on the phone

- How long the change takes with a real ledger, and that the encrypted copy works with Android's secure storage.
- The screens in English, Bangla, light, dark and at 130% text.
- The Today widget after a change.

## Known limits

- One rate is used for all entries, old and new.
- Edit fields show yen as "1200.00".
- The widget picker's still picture shows ৳ until the widget is placed.
