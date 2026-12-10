/** SRS §16.4: at least 8 characters, entered twice, never stored. */
export const MIN_PASSPHRASE_LENGTH = 8;

export type PassphraseProblem = 'TOO_SHORT' | 'MISMATCH';

/**
 * Unicode NFC, so the same Bangla passphrase typed on two keyboards (which may emit
 * composed or decomposed forms) derives the same key. Nothing else is changed:
 * spaces and case are part of the passphrase.
 */
export function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFC');
}

/** Length is counted in code points, so a Bangla conjunct is not undercounted or overcounted by UTF-16 units. */
export function checkNewPassphrase(passphrase: string, confirmation: string): PassphraseProblem | null {
  const normalized = normalizePassphrase(passphrase);
  if ([...normalized].length < MIN_PASSPHRASE_LENGTH) return 'TOO_SHORT';
  if (normalized !== normalizePassphrase(confirmation)) return 'MISMATCH';
  return null;
}
