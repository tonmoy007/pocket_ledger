/** What the user types before a reset. The same in both languages: every keyboard can type it. */
export const RESET_WORD = 'RESET';

/** Case and spaces at the ends do not matter: phone keyboards add both on their own. */
export function isResetConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === RESET_WORD;
}
