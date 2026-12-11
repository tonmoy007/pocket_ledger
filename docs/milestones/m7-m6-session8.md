# M7 and M6 session 8 — Money Habit Loop H3, then H2 (2026-12-10)

Session 8 of the phased order (D-140, [`execution-plan.md`](../execution-plan.md)): the third phase of the Money Habit Loop (SRS §23, M7: Baki Khata, Paste-a-Message, the 48-hour list, Dokan / Ghor), then the second (M6: Worth it?, the weekly story, Nijer Niyom, occasions and Eid funds, family and giving pots, How am I doing). Decisions D-148 to D-159 in [`plan.md`](../plan.md).

**Status: built and tested off-device. Not yet run on an emulator or a phone.** M7 and M6 are not accepted until `e2e:baki` and `e2e:h2` have run on a release build and the screens have been looked at in both languages.

## What was built

| Area | What | Where |
|---|---|---|
| Migration 012 | `transactions.external_ref_hash`, `iou_entries.transaction_id`, `pots.target_minor` and `target_date`; `wishes`, `transaction_tags`, `occasions`, `habit_rules`, `story_log`. All STRICT, backed up, with `ledger_version` triggers (D-148) | `src/db/migrations/012-habit-loop-h3-h2.ts`, `src/db/backup-tables.ts` |
| Baki Khata | Totals (owed to you, you owe, shop credit), open and settled people, a person's page with Got back / Paid back, person or shop, and a reminder in three tones the user shares from their own messenger (the app sends nothing, reads no contacts). Repayments match the oldest amounts first; more than is open is refused. Quiet Home card only for money owed to the user after 4 weeks, snoozed 14 days | `src/domain/habit/baki.ts`, `src/features/loop/baki-*.tsx`, `party-screen.tsx`, `app/baki/` |
| Shop credit | "On credit at this shop" on a new expense: the expense plus a linked payable, one undo group; deleting the expense takes the payable with it (D-152) | `transaction-service.ts`, `entry-extras.tsx` |
| Paste-a-Message | A Paste button on the new-entry form: bKash-style, Nagad and bank debit / credit messages; Bengali digits read; the amount must appear in the text. Fills type, amount, payee and date; offers a fee; cash out fills only its fee; warns when the same reference was saved before. The text is never stored or logged; only a SHA-256 of the reference (D-149, D-153) | `src/domain/habit/paste-message.ts`, `src/features/transactions/entry-extras.tsx` |
| 48-hour list | Park a want with its rough price; two days later one Home card asks "Still want it?" with what it is in the user's own numbers (days of today's number, the pot it would take). Bought it opens a filled entry. Wishes are in no total (D-155) | `src/domain/habit/wishes.ts`, `wishes-screen.tsx`, `app/wishes.tsx` |
| Dokan / Ghor | Business mode in Settings (off); Ghor / Dokan on the entry form, starting at the last one used; a Ghor / Dokan filter in the list. Aaj Koto? counts home spending only (D-151) | `settings-screen.tsx`, `transaction-filters.tsx`, `habit-repository.ts` |
| Entry shortcuts | "I lent this", "I borrowed this", "Thinking of buying" move the typed amount to the right place (D-159) | `entry-extras.tsx` |
| Worth it? | A Home card about yesterday's largest non-essential purchases (at most 3), thumbs up or down; a setting turns it off. Summaries need 8 tags (D-150) | `src/domain/habit/worth-it.ts`, `loop-card.tsx` |
| Weekly story | On the chosen day from 14:00: three facts, swiped page by page, then one suggested rule from an actionable fact, "make my own" or "not this week". No story under three facts. Runs as the `weekly_story` workflow (D-156) | `src/domain/habit/weekly-story.ts`, `story-screen.tsx`, `app/story.tsx` |
| Nijer Niyom | One rule for seven days (per purchase, per day, per week, or none), on a non-essential category or a shop; a dot per day and "held on N of M days"; Keep, Change or Drop at the end (D-157) | `src/domain/habit/rules.ts`, `rule-screen.tsx`, `app/rule.tsx` |
| Occasions and Eid funds | Eid ul-Fitr, Eid ul-Adha, Pohela Boishakh and the school year, all off by default, dates editable (Eid shown as an estimate), plus the user's own. From 12 weeks before, a card offers a fund: last year's extra spending around the date (entries can be unticked) or a typed target, and the weekly amount rounded up to ৳50. The fund is a pot with a target (D-154) | `src/domain/habit/occasions.ts`, `occasions-screen.tsx`, `fund-screen.tsx`, `app/occasions/` |
| Family and giving pots | A monthly "Sent this month?" card for a planned family or giving pot, Add it opens a filled entry; a "Family pot" suggestion on Plan; the Zakat helper (2.5%, nothing saved) on Plan when a giving pot exists (D-158) | `loop-service.ts`, `plan-hub.tsx` |
| How am I doing | Five private trends with small bar charts: counted, planned, ready early, worth it, runway (an estimate), and worth it by category. Each says "Not enough data yet" below its minimum | `src/domain/habit/how-am-i-doing.ts`, `how-screen.tsx`, `app/how.tsx` |
| Plan hub | Six tiles on Plan: Baki Khata, 48-hour list, occasions, my rule, your week, how am I doing | `plan-hub.tsx`, `plan-screen.tsx` |
| Home cards | After the H1 cards: story, occasion, Worth it?, rule end, wish, family pot, Baki. One card at a time; dismissing writes no ledger data | `loop-service.ts` (`nextCard`), `loop-card.tsx` |
| Copy | 269 new keys in `en` and `bn`; the wording test now also scans `baki.`, `wish.`, `worth.`, `story.`, `rule.`, `occasion.`, `family.`, `how.`, `paste.`, `sphere.`, `hub.`, `zakat.` | `tests/unit/habit-wording.test.ts` |

Motion: cards and list rows enter, leave and re-lay out with Reanimated, the story's page dots stretch, How am I doing's bars fade in; all follow the system reduce-motion setting. Saves give a success haptic.

## Acceptance (SRS §17) against what was tested

| Criterion | Evidence |
|---|---|
| Lending and borrowing never count as expense or income | `loop-service.test.ts`: no `transactions` row and zero totals after lent and borrowed |
| No SMS or contacts permission; clipboard read only on Paste | No permission added (`expo-clipboard` declares none); the only `getStringAsync` call is in the Paste button's handler |
| A pasted amount must appear in the text; raw text never stored or logged | `readPastedMessage` guard and tests; the service schema refuses any message text and stores only the hash |
| A wish never appears in any total | Wishes live in their own table; test checks no `transactions` row |
| A story shows only facts above the threshold; none with fewer than three | `weekly-story` unit tests; service test for a quiet week |
| Essentials never offered for Worth it? or a rule | `isAskable` tests; `startRule` refuses `cat_healthcare` (`ESSENTIAL`); the rule editor lists non-essential categories only |
| Occasions off by default, dates editable | Service test |
| A model fallback is silent | The card orderer path is rules-only; an invalid order falls back to the score order (unit test) |

## Checks run

| Command | Result |
|---|---|
| `npm run verify` (typecheck app and tests, eslint, jest) | Pass: 2,151 tests, 23 skipped (the SQLCipher suite without the host library) |
| `npm run test:sqlcipher` | Pass: 16 of 16 encrypted backup tests, with the five new tables in the backup |
| New tests | `tests/unit/habit-loop-h3-h2.test.ts` (37: Baki matching and totals, paste samples for bKash, Nagad and a bank, wishes, Worth it?, rules, occasions and Zakat, the story, How am I doing), `tests/integration/loop-service.test.ts` (17, real SQL), settings tests for the four new settings |

## Not verified

- No emulator or phone run: no screen has been seen, in either language. `.maestro/baki.yaml` (`npm run e2e:baki`) and `.maestro/habit-h2.yaml` (`npm run e2e:h2`) are written, not run.
- No native build here; `expo-clipboard` is a new native module, so the dev client and the beta APK must be rebuilt.
- The paste templates are built from the providers' published message shapes, not from the owner's real messages; each provider changes its wording from time to time.

## Known limits

- The What-If simulator (SRS §11) is not built; the 48-hour list shows the user's own numbers instead (D-155).
- The card orderer helper runs on rules only; no model is wired (SRS §23.4).
- Business mode has no "drawings" line, and a Pocket Check counts all money on hand (D-151).
- Cards only, no notifications (SRS §23.7, D-55).

## Next

1. Rebuild the dev client and the beta APK on the Mac (new native module), then run `e2e:baki`, `e2e:h2` and `e2e:habit`, and look at Baki Khata, the story, occasions and How am I doing in Bangla.
2. Paste a few real bKash, Nagad and bank messages; add any that fail as fixtures with the private parts changed.
3. The owner answers D-148 to D-159.
