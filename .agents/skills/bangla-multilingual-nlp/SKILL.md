---
name: bangla-multilingual-nlp
description: Normalize and parse Bangla, English, and Banglish financial language for PocketLedger voice entry and natural-language queries. Use for numeral, amount, date, category, merchant, or multilingual intent handling.
---

# Bangla, English, and Banglish NLP

## Mission
Convert multilingual user language into validated structured candidates without inventing missing financial information.

## Supported input
- Bangla script: `আজকে বাজারে ১২০০ টাকা খরচ করেছি`
- English: `Spent 500 taka on lunch`
- Banglish: `Ajke lunch e 350 taka khoroch`
- Mixed forms: `আজ lunch এ 350 taka খরচ`

## Normalization pipeline
1. Preserve original input for review.
2. Normalize Unicode consistently (including Bengali combining marks).
3. Map Bengali digits `০১২৩৪৫৬৭৮৯` to ASCII digits for parsing while retaining original text.
4. Normalize common currency forms: `টাকা`, `taka`, `tk`, `BDT`.
5. Normalize common number words and shorthand only when unambiguous (`1.2k` = 1200).
6. Normalize known date phrases using device locale/timezone.
7. Apply a maintainable synonym dictionary for categories and transaction verbs.
8. Extract candidate fields with deterministic rules.
9. Validate the candidate with Zod/domain validation.
10. Ask the user to resolve missing or ambiguous values.

## Parsing constraints
- Do not infer an amount if none is present.
- Do not interpret an ambiguous number as money without context.
- Distinguish income verbs (`পেয়েছি`, `received`, `salary পেলাম`) from expense verbs (`খরচ`, `spent`, `paid`).
- Distinguish transaction date from recording date.
- Resolve relative dates against an injected clock and explicit timezone, not a hard-coded date.
- Preserve merchant names; do not over-normalize proper nouns.
- Support user corrections and learn only through explicit local preferences, not hidden assumptions.
- Confidence scores must be calibrated from evaluation data; do not fabricate precision.

## Candidate contract
Return a discriminated parse result:
- `success` with candidate fields and per-field confidence/evidence
- `needs_clarification` with explicit missing/ambiguous fields
- `unsupported` with reason
- `error` with recoverable diagnostic code

Candidate fields may include transaction type, integer amount in poisha, currency, category suggestion, merchant, description, local transaction date, and source text.

## Financial correctness
- Convert decimal taka to poisha using decimal-safe parsing, not floating-point multiplication.
- Reject invalid precision beyond the supported currency scale or apply a documented rounding rule.
- Validate positive amounts and configured limits.
- Never let an NLP parser write to SQLite.
- User confirmation is required before a candidate becomes a transaction.

## Query-language support
For Ask Your Money, parse questions into a strict allowlisted query-intent schema. Support categories, date ranges, merchants, top-N, and comparisons. The query engine—not the language model—performs calculations.

## Evaluation
Maintain a versioned dataset of at least 100 representative utterances covering:
- Bangla, English, Banglish, and mixed language
- digit styles and amount formats
- income and expense verbs
- relative dates
- category synonyms
- merchant names
- noise, incomplete, and ambiguous examples

Track exact amount accuracy, transaction-type accuracy, date accuracy, category accuracy, clarification precision, and false-save rate.

## Definition of done
The parser is deterministic for covered rules, uncertain inputs trigger clarification, original text is reviewable, and evaluation results are documented.
