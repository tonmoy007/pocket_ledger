# Pocket Ledger sideloaded beta (after H1)

**Updated:** 2026-12-10 · **Plan:** [`../plan.md`](../plan.md) risk table and open item 8 · **Build:** `npm run beta:apk`

About five people use the Android release build for three weeks after H1 (M5). The beta answers one question from the plan's risk table: do the habit features change behaviour? We cut or redesign before H2 if either signal fails:

| Signal | Passes when | Read from |
|---|---|---|
| Pocket Check keeps being used | A tester still does a Pocket Check in week 3 | "Pocket Checks" in the report (3 or more over 3 weeks) |
| Untracked money shrinks | The untracked share of spending is 30% or less by week 3 | "Untracked share of spending" band in the report |

Nothing leaves a tester's phone unless they share it. The app has no network permission in release builds, sends nothing by itself, and the report is plain text the tester reads before sharing.

## 1. Before the first build (owner)

These need the owner's accounts or keys, so nothing here is done for you:

1. **Signing key.** The owner chose their own key (D-90): create it before the first APK goes out, and never send a debug-signed build. An APK signed with the debug key cannot be updated by one signed with a real key: the tester would have to uninstall and lose their ledger (they can restore an encrypted backup). Create it on your Mac with `keytool -genkeypair -v -storetype PKCS12 -keystore ~/keys/pocketledger-upload.jks -alias pocketledger -keyalg RSA -keysize 2048 -validity 10000`, keep it outside the repository, and add these lines to `~/.gradle/gradle.properties`:

   ```properties
   POCKETLEDGER_UPLOAD_STORE_FILE=/absolute/path/to/pocketledger-upload.jks
   POCKETLEDGER_UPLOAD_STORE_PASSWORD=...
   POCKETLEDGER_UPLOAD_KEY_ALIAS=pocketledger
   POCKETLEDGER_UPLOAD_KEY_PASSWORD=...
   ```

   `plugins/with-release-signing.js` signs release builds with that key when the property is present, and with the debug key otherwise. Never commit the keystore or the passwords (`*.jks` is already ignored). Keep a copy of the keystore somewhere safe: losing it means testers reinstall.
2. **How the APK reaches testers.** Any private channel you already use (a cable, a messaging app, a shared drive). No Play Console or EAS account is needed for a sideloaded beta.
3. **Testers.** About five people with Android phones (Android 8 or later, arm64). Mixed Bangla and English readers if possible.

## 2. Build

On the Mac, from the repository root:

```sh
npm ci
npm run beta:apk            # emulator build: BETA_ABI=x86_64 BETA_ALLOW_DEBUG_KEY=1 npm run beta:apk
```

The script stops if the upload key is not set (D-90), then runs `npm run verify`, `expo prebuild --clean`, `./gradlew assembleRelease` for one ABI, copies the APK to `dist/pocketledger-beta-<version>-<abi>.apk`, refuses to finish if the APK declares `INTERNET`, and prints the SHA-256 to send with the file. Each new beta build needs a higher `expo.android.versionCode` in `app.json` (2 for 0.2.0, 3 for 0.2.1, 4 for 0.3.0, 5 for 0.4.0, 6 for 0.4.1, 7 for 0.4.2, 8 for 0.5.0, 9 for 0.5.1, 10 for 0.5.2, 11 for 0.5.3, 12 for 0.5.4), or Android refuses the update.

Before sending it out: install it on the emulator, run `npm run e2e:smoke` and `npm run e2e:habit`, and open Home, Pocket Check and Plan in Bangla.

## 3. What to send each tester

> Thank you for trying Pocket Ledger. It keeps your money records only on your phone.
>
> 1. Open the APK file and allow "Install unknown apps" for the app you opened it from when Android asks. Turn that permission off again afterwards.
> 2. Open Pocket Ledger and pick your language.
> 3. Use it for three weeks the way you normally handle money. Settings → Beta feedback lists what to try.
> 4. At the end of each week, open Settings → Beta feedback, add a few words if you like, read the report, and tap Share report to send it to me.
>
> The report has counts only: no amounts, no names, no categories. If you stop using the app, tell me why. That is the most useful thing you can share.

## 4. Week by week

| Week | Tester tries | Owner checks |
|---|---|---|
| 1 | Set the opening balance and the next income date. Add every expense. Do the first Pocket Check (it only sets the starting count). Add one bill. Make one encrypted backup | Everyone installed; the first report arrives |
| 2 | Pocket Check on the chosen evening. When income arrives, plan it into pots. Glance at today's number each morning. Tap Paid when a bill is paid | "Pocket Checks" at 2 or more; any confusing copy in the notes |
| 3 | Same as week 2. Try "Lent / gave on credit" if it happens | The two signals above; decide with the plan's risk table |

## 5. What the report holds

Built by `src/domain/beta/report.ts`, shown in full before sharing:

- App version, database schema version, language; platform and OS version.
- Over the last 21 days: number of entries (not counting Pocket Check adjustments), Pocket Checks, incomes planned into pots, bills marked paid.
- The untracked share of spending as a band: none, under 10%, 10% to 30%, over 30%, or no spending recorded.
- The tester's own notes, up to 2,000 characters.

It never holds an amount, a payee, a category, a note from an entry or the date of an entry. Sharing uses the phone's own share sheet (React Native `Share`); the app chooses no destination.

## 6. Known limits of this beta

- No notifications: the Pocket Check, split and bill prompts are cards on Home (SRS §23.7, D-55).
- Money a tester borrowed or owes a shop is not tracked yet (H3). Only "Lent" is, from Pocket Check.
- Voice entry is not in this build (M2).
- The receipt scanner reads English receipts only.
