# Wallets with a running balance (2026-12-27)

Fourth batch from the owner's iPhone feedback of 2026-12-26: "how the payment have been done (adjust pocket)". The owner chose a balance per wallet. Decisions D-262 to D-266. **Migration 015**, so an older app cannot open the ledger or a backup made after it. No new permission or library.

**Status: built, not accepted. Not run on an iPhone, an Android phone or an emulator.**

## What changed

- **Paid from / Received in** on new and edited entries, quick add, receipts, bills, finishing a shopping trip, and Baki Khata.
- **Plan** lists the wallets with their balances. Each has a page: how the balance is worked out, and what went in and out.
- **Move money** between wallets, with an optional charge. A pasted cash out or deposit offers it.
- **Entries** can be filtered by wallet; the CSV export has a Wallet column.
- **Pocket Check** shows what the records say beside each place.
- **Quick add** scrolls its choices on a short screen, so the keypad and Save stay in view.

Balances start with the first Pocket Check. Older entries stay "Not set".

## Verification

| Check | Result |
|---|---|
| Type check, ESLint | Passed |
| Jest | 2,986 tests passed, 1 skipped, with the long-receipt work merged in and the host SQLCipher built, so backup and restore with wallets ran on a real encrypted file |
| `expo export --platform ios` | The app's JavaScript bundles |
| Plan's wallets, a wallet's page, Move money and quick add with made-up data, drawn in a browser at 360 dp, English and Bangla | Looked at |

## To check on the phones

- [ ] The update from the installed build keeps every entry (migration 015)
- [ ] Add a wallet on Plan, do a Pocket Check, add an entry: the balance follows; Undo puts it back
- [ ] Move money with a charge; Undo removes both
- [ ] Paste a bKash cash out and a bank deposit: the wallet is chosen and the move is offered
- [ ] Quick add on a small iPhone and with large text: Save in view
- [ ] Paid on a bill names the wallet
- [ ] Backup and restore with wallets
- [ ] `npm run e2e:wallets`
