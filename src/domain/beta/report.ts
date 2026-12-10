/**
 * The beta report (docs/beta/README.md): what a tester chooses to send back, as plain text they
 * read before sharing. It never holds an amount, a payee, a category, a note or a date of an
 * entry: only counts, a coarse share, and the app and phone versions. The app sends nothing
 * itself: the tester picks where to share it (invariant 1).
 */
export const BETA_WINDOW_DAYS = 21;

export type UntrackedShare = 'none' | 'under_10' | 'from_10_to_30' | 'over_30' | 'no_spending';

/** Untracked (Pocket Check) spending as a share of all spending, in three coarse bands. */
export function untrackedShare(reconcileMinor: number, expenseMinor: number): UntrackedShare {
  if (expenseMinor <= 0) return 'no_spending';
  if (reconcileMinor <= 0) return 'none';
  const tenths = (reconcileMinor * 100) / expenseMinor;
  if (tenths < 10) return 'under_10';
  if (tenths <= 30) return 'from_10_to_30';
  return 'over_30';
}

export interface BetaFacts {
  readonly appVersion: string;
  readonly schemaVersion: number;
  readonly platform: string;
  readonly osVersion: string;
  readonly language: string;
  readonly entries: number;
  readonly checks: number;
  readonly splits: number;
  readonly billsPaid: number;
  readonly share: UntrackedShare;
}

export interface BetaLabels {
  readonly title: string;
  readonly app: string;
  readonly phone: string;
  readonly window: string;
  readonly entries: string;
  readonly checks: string;
  readonly splits: string;
  readonly billsPaid: string;
  readonly share: string;
  readonly shareValue: string;
  readonly notes: string;
}

/** Notes are the tester's own words, trimmed and capped. */
export const BETA_NOTES_MAX = 2000;

export function buildBetaReport(facts: BetaFacts, labels: BetaLabels, notes: string): string {
  const clean = notes.trim().slice(0, BETA_NOTES_MAX);
  const lines = [
    labels.title,
    `${labels.app}: ${facts.appVersion} (db ${facts.schemaVersion}, ${facts.language})`,
    `${labels.phone}: ${facts.platform} ${facts.osVersion}`,
    labels.window,
    `- ${labels.entries}: ${facts.entries}`,
    `- ${labels.checks}: ${facts.checks}`,
    `- ${labels.splits}: ${facts.splits}`,
    `- ${labels.billsPaid}: ${facts.billsPaid}`,
    `- ${labels.share}: ${labels.shareValue}`,
  ];
  if (clean.length > 0) lines.push('', `${labels.notes}:`, clean);
  return lines.join('\n');
}
