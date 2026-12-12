---
name: mobile-ui-ux
description: Design and implement PocketLedger mobile interfaces with fast expense entry, accessible interactions, localization, and clear review states. Use when changing screens, navigation, forms, visual components, or interaction flows.
---

# Mobile UI/UX

## Mission
Make routine expense capture fast, understandable, and reliable on small Android and iOS screens. Familiar patterns take priority over novelty.

## Product navigation
The tab bar (D-160) holds:
1. Home
2. Transactions
3. Reports
4. Plan (opens the Plan hub)

and a separate + button that opens the Capture sheet: quick add, scan, voice, paid a bill, income, Baki, Pocket Check. Voice and Scan are reached from there.

Follow `docs/ui-rules.md` for theming, motion and component patterns.

Settings should be reachable without competing with primary actions.

## Interaction principles
- Optimize common expense entry for minimal taps.
- Make amount entry visually prominent.
- Use sensible defaults (today's date, recently used category) without hiding editable values.
- Keep primary actions reachable for one-handed use.
- Provide clear loading, empty, success, error, and permission-denied states.
- Use confirmation for uncertain voice/OCR extraction and destructive operations.
- Provide undo for supported deletion actions.
- Avoid excessive dialogs, nested navigation, and notification noise.
- Never imply an expense was saved before persistence succeeds.
- Do not use color as the only signal for income, expense, errors, or confidence.

## Voice review
Show the transcript and editable structured fields. Clearly distinguish:
- recognized text
- extracted candidate values
- missing or ambiguous fields
- confirmed transaction data

The user must be able to edit, confirm, or cancel. Missing/ambiguous amount must block saving.

## Receipt review
Show the receipt image or thumbnail alongside editable merchant, date, line items, subtotal, tax, discount, and total. Surface arithmetic mismatch without silently changing extracted values.

## Localization and accessibility
- Support English and Bangla UI.
- Allow Bangla, English, and Banglish speech input.
- Test long translated labels and Bangla text shaping.
- Use accessible labels, roles, focus order, touch targets, and screen-reader announcements.
- Respect font scaling and system appearance where practical.
- Format BDT amounts and dates consistently with locale-aware utilities.
- Avoid hard-coded user-visible strings; use localization resources.

## Visual system
Reuse existing React Native Paper theme tokens and shared components. Do not introduce a second design system or arbitrary per-screen styling. Maintain consistent spacing, typography, iconography, and component states.

## Validation
Review screens at narrow and large device sizes, light/dark themes if supported, large text settings, and both languages. Test keyboard behavior, safe areas, scrolling, and Android back navigation.

## Definition of done
A user can understand the screen without explanation, complete the primary task efficiently, correct mistakes, and recover from errors without losing entered data.
