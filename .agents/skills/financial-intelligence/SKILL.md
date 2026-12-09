---
name: financial-intelligence
description: Build PocketLedger Spending Memory, including spending patterns, anomaly detection, recurring payment suggestions, budgets, and cash-flow estimates from confirmed local transactions.
---

# Financial Intelligence — Spending Memory

## Mission
Turn confirmed transaction history into useful, explainable insights. Every numerical claim must be reproducible from local records or explicit user settings.

## Trust boundary
- Analyze confirmed, non-deleted transactions only.
- Never use unconfirmed speech/OCR candidates as financial facts.
- Never invent totals, baselines, recurring bills, or forecasts.
- Do not let an LLM calculate or write financial records.
- Keep all analysis local.
- Distinguish observed history from estimates and predictions.

## Initial modules

### Spending patterns
Calculate daily, weekly, and monthly totals; category distributions; merchant frequency; average transaction size; and rolling baselines. Use SQL aggregation where practical.

### Anomaly detection
Start with robust, explainable methods:
- category-specific historical median
- median absolute deviation (MAD)
- rolling mean/median
- minimum history/sample-size requirements

Avoid alarming labels when there is insufficient history. Describe an event as unusual relative to the user's baseline, not inherently bad.

### Recurring expense detection
Find candidate repetitions using merchant similarity, amount tolerance, category, and interval consistency. Return a suggestion with evidence, observed dates, typical amount, and confidence. Ask the user to confirm before creating a recurring rule.

### Budget insights
Compare actual category spending against user-defined budgets. Do not imply a budget exists if the user has not configured one. Clearly distinguish budget remaining from cash balance.

### Cash-flow estimates
Estimate upcoming outflows from user-confirmed recurring rules and transparent assumptions. Mark estimates as estimates. Do not present projected balance as guaranteed.

## Insight contract
Each insight should contain:
- stable ID
- insight type
- period
- affected category/merchant when applicable
- source transaction IDs or aggregate query provenance
- observed values and baseline values
- calculation method/version
- confidence or evidence level
- localization message key
- created/expiry timestamps

The UI should be able to explain why an insight appeared.

## Noise control
- Deduplicate repeated insights.
- Set minimum thresholds and minimum history.
- Avoid sending repeated notifications for the same pattern.
- Let users dismiss insights.
- Do not shame or moralize about spending.
- Prefer one useful insight over many low-value observations.

## Performance
Use incremental aggregation or cached summaries only when correctness can be preserved. Invalidate caches after transaction changes, deletion, restore, category edits, or timezone changes affecting periods.

## Money Habit Loop (SRS §23)
Spending Memory supplies the verified facts the habit loop shows: the weekly story's candidate facts, recurring bills for Bill Diyechi?, upcoming payments and the income cycle for Aaj Koto?. The same rules hold there:
- Every figure is computed from confirmed records by reviewed code, in integer poisha, and opens its working in one tap.
- Below the minimum history, say "not enough data yet" and what is needed.
- Next expected income for irregular earners is cautious (75th percentile of gaps, 25th percentile of amounts), never the average. A hand-set date wins.
- Essentials (health, rent, education, family support, giving) are never questioned or offered for a rule.
- A model may only pick or order facts the code already computed (SRS §23.4).

## Testing
Use synthetic and fixture datasets with known expected results. Test sparse history, outliers, refunds, deleted records, category changes, date boundaries, and recurring patterns with variable amounts.

## Definition of done
Every insight is explainable and reproducible, uses confirmed local data, has sparse-data safeguards, and never mutates the transaction ledger.
