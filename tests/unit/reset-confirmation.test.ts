import { isResetConfirmed } from '@/domain/settings/reset-confirmation';

describe('the word typed before a reset', () => {
  it.each(['RESET', 'reset', 'Reset ', '  RESET'])('accepts %j', (typed) => expect(isResetConfirmed(typed)).toBe(true));
  it.each(['', ' ', 'RESE', 'RESETS', 'RE SET', 'yes'])('refuses %j', (typed) => expect(isResetConfirmed(typed)).toBe(false));
});
