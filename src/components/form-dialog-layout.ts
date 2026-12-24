/** Space between the dialog and the screen edge or the keyboard. */
export const DIALOG_GAP = 12;

interface DialogSpace {
  readonly windowHeight: number;
  readonly insetTop: number;
  readonly insetBottom: number;
  /** How much of the window the keyboard covers. */
  readonly overlap: number;
  readonly verticalMargin: number;
}

/**
 * Keeps a dialog inside the screen: between the status bar and the open keyboard, or no taller than
 * the safe area while it is closed. `verticalMargin` is what Paper puts above and below a dialog.
 */
export function dialogRoom({ windowHeight, insetTop, insetBottom, overlap, verticalMargin }: DialogSpace): { marginTop?: number; marginBottom?: number; maxHeight: number } {
  if (overlap <= insetBottom) {
    const margin = Math.max(verticalMargin, DIALOG_GAP);
    return { maxHeight: windowHeight - insetTop - insetBottom - 2 * margin };
  }
  return {
    marginTop: DIALOG_GAP,
    // Paper already keeps the bottom safe area free, and the keyboard covers it.
    marginBottom: overlap - insetBottom + DIALOG_GAP,
    maxHeight: windowHeight - insetTop - overlap - 2 * DIALOG_GAP,
  };
}
