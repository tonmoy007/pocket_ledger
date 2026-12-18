/**
 * Home's one contextual next action (docs/ux-audit-implementation-spec.md UX-021):
 * the app proposes at most one thing to do next, in a fixed priority order. Savings and
 * shopping have no inputs yet (P6 and P5); the slot takes them when those exist.
 */
export type ContextualAction = 'receipt' | 'bill' | 'salary-split' | 'pocket-check' | 'savings' | 'shopping';

export interface ContextualInputs {
  /** A receipt scan was stopped before Save and can be resumed (D-135). */
  readonly receipt: boolean;
  /** A bill is inside its reminder window. */
  readonly bill: boolean;
  /** An income just arrived and splitting it is on offer. */
  readonly salarySplit: boolean;
  /** A Pocket Check or other habit-loop card is waiting. */
  readonly pocketCheck: boolean;
  /** A savings goal is active (P6, not built yet). */
  readonly savings?: boolean;
  /** A shopping recommendation is ready (P5, not built yet). */
  readonly shopping?: boolean;
}

/** Priority: an unfinished scan, then a due bill, then a fresh salary, then a habit card. */
export const CONTEXTUAL_ORDER: readonly ContextualAction[] = ['receipt', 'bill', 'salary-split', 'pocket-check', 'savings', 'shopping'];

/** The single action Home may show, or null when nothing is asking for the user. */
export function pickContextualAction(inputs: ContextualInputs): ContextualAction | null {
  const present: Record<ContextualAction, boolean> = {
    receipt: inputs.receipt,
    bill: inputs.bill,
    'salary-split': inputs.salarySplit,
    'pocket-check': inputs.pocketCheck,
    savings: inputs.savings === true,
    shopping: inputs.shopping === true,
  };
  return CONTEXTUAL_ORDER.find((action) => present[action]) ?? null;
}
