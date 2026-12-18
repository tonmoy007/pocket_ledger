import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONTEXTUAL_ORDER, pickContextualAction } from '@/domain/dashboard/next-action';

/** UX-021 (docs/ux-audit-implementation-spec.md): one contextual next action on Home. */
describe('Home next action (UX-021)', () => {
  const none = { receipt: false, bill: false, salarySplit: false, pocketCheck: false };

  it('returns nothing when nothing is asking for the user', () => {
    expect(pickContextualAction(none)).toBeNull();
  });

  it('shows only one action at a time, in the documented priority order', () => {
    expect(pickContextualAction({ ...none, receipt: true, bill: true, salarySplit: true, pocketCheck: true })).toBe('receipt');
    expect(pickContextualAction({ ...none, bill: true, salarySplit: true, pocketCheck: true })).toBe('bill');
    expect(pickContextualAction({ ...none, salarySplit: true, pocketCheck: true })).toBe('salary-split');
    expect(pickContextualAction({ ...none, pocketCheck: true })).toBe('pocket-check');
    expect(CONTEXTUAL_ORDER).toEqual(['receipt', 'bill', 'salary-split', 'pocket-check', 'savings', 'shopping']);
  });

  it('takes the savings and shopping inputs when those features exist, but they stay off by default', () => {
    expect(pickContextualAction({ ...none, savings: true, shopping: true })).toBe('savings');
    expect(pickContextualAction({ ...none, shopping: true })).toBe('shopping');
    expect(pickContextualAction({ ...none, pocketCheck: true, savings: true })).toBe('pocket-check');
  });

  it('wires the picker into Home so a receipt scan, bill and habit card never show together', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'src', 'features', 'dashboard', 'dashboard-screen.tsx'), 'utf8');
    expect(source).toContain('pickContextualAction({');
    expect(source).toContain("showCard={action === 'bill'}");
    expect(source).toContain("action === 'salary-split' || action === 'pocket-check'");
    expect(source).toContain("action === 'receipt' && resumeRun !== null");
    const bills = readFileSync(join(__dirname, '..', '..', 'src', 'features', 'bills', 'home-bills.tsx'), 'utf8');
    expect(bills).toContain('showCard = true');
    expect(bills).toContain('card !== undefined && showCard');
  });
});
