import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/**
 * D-61 wording check on habit-loop copy (SRS §23.2, AGENTS.md invariant 11): no shame words, no
 * streaks or badges, and pots never claim that money was moved, saved or locked.
 */
const HABIT_PREFIXES = ['today.', 'pocket.', 'split.', 'plan.', 'beta.', 'bills.', 'baki.', 'wish.', 'worth.', 'story.', 'rule.', 'occasion.', 'family.', 'how.', 'paste.', 'sphere.', 'hub.', 'zakat.'];

const EN_BANNED = [
  /\bmissing\b/i,
  /\bwasted?\b/i,
  /\byou lost\b/i,
  /\bstreak/i,
  /\bbadge/i,
  /\boverspent\b/i,
  /\bmissed\b/i,
  /\bbad\b/i,
  /(?<!\bno )\b(money|taka|it) (was|is|has been) (moved|saved|locked|transferred)\b/i,
  /\b(moved|transferred|locked) (to|into) (a|the|your) pot\b/i,
];
const BN_BANNED = [/নষ্ট/, /অপচয়/, /হারিয়ে/, /হারালেন/, /স্ট্রিক/, /ব্যাজ/];

function habitEntries(dictionary: Readonly<Record<string, string>>): [string, string][] {
  return Object.entries(dictionary).filter(([key]) => HABIT_PREFIXES.some((prefix) => key.startsWith(prefix)));
}

describe('habit-loop wording (D-61)', () => {
  it('has habit copy to check', () => {
    expect(habitEntries(en).length).toBeGreaterThan(100);
  });

  it.each(habitEntries(en))('en %s uses no banned wording', (_key, text) => {
    for (const pattern of EN_BANNED) expect(text).not.toMatch(pattern);
  });

  it.each(habitEntries(bn))('bn %s uses no banned wording', (_key, text) => {
    for (const pattern of BN_BANNED) expect(text).not.toMatch(pattern);
  });

  it('never calls today\'s number a balance, except to say it is not one', () => {
    for (const [key, text] of habitEntries(en).filter(([name]) => name.startsWith('today.'))) {
      if (/balance/i.test(text)) expect({ key, text }).toEqual({ key, text: expect.stringMatching(/not a balance|opening balance/i) });
    }
  });
});
