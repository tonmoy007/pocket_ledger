import { checkNewPassphrase, normalizePassphrase } from '@/domain/backup/passphrase';

describe('backup passphrase rules', () => {
  it('needs at least 8 characters, counted as code points', () => {
    expect(checkNewPassphrase('1234567', '1234567')).toBe('TOO_SHORT');
    expect(checkNewPassphrase('12345678', '12345678')).toBeNull();
    // 8 Bangla letters, each one UTF-16 unit; and an emoji counts once, not twice.
    expect(checkNewPassphrase('আমারটাকাআছে', 'আমারটাকাআছে')).toBeNull();
    expect(checkNewPassphrase('🙂🙂🙂🙂', '🙂🙂🙂🙂')).toBe('TOO_SHORT');
  });

  it('must be entered the same way twice', () => {
    expect(checkNewPassphrase('correct horse', 'correct house')).toBe('MISMATCH');
    expect(checkNewPassphrase('correct horse', 'Correct horse')).toBe('MISMATCH');
  });

  it('treats composed and decomposed Bangla as the same passphrase', () => {
    expect(normalizePassphrase('য়')).toBe(normalizePassphrase('য়'));
    expect(checkNewPassphrase('ময়না পাখি ২০২৬', 'ময়না পাখি ২০২৬')).toBeNull();
  });
});
