/** Rows shown before "Show more". */
export const SHARES_SHOWN = 5;

/** The first rows and how many are left out. One row over is shown: a button in its place saves nothing. */
export function visibleShares<T>(rows: readonly T[], all: boolean): { readonly shown: readonly T[]; readonly hidden: number; readonly folds: boolean } {
  const folds = rows.length > SHARES_SHOWN + 1;
  if (!folds || all) return { shown: rows, hidden: 0, folds };
  return { shown: rows.slice(0, SHARES_SHOWN), hidden: rows.length - SHARES_SHOWN, folds };
}
