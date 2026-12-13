import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { bn } from '@/localization/bn';
import { en } from '@/localization/en';

/** The owner's UX rules of 2026-12-13, as far as source text can show them, for the model card. */
describe('model card follows the UX rules', () => {
  const source = readFileSync(join(__dirname, '..', '..', 'src', 'features', 'settings', 'model-card.tsx'), 'utf8');

  it('uses skeleton placeholders, never a spinner', () => {
    expect(source).not.toMatch(/ActivityIndicator/);
    expect(source).toContain('SkeletonBlock');
  });

  it('keeps advanced details collapsed until asked, in the card and the import dialog', () => {
    expect(source).toContain('useState(false);\n  const [confirmDetails, setConfirmDetails] = useState(false);');
    expect(source).toContain('testID="ai-model-details"');
    expect(source).toContain('testID="ai-model-confirm-details"');
  });

  it('says what shows up in the empty state, in both languages', () => {
    expect(en['ai.model.status.none']).toMatch(/shows here/);
    expect(bn['ai.model.status.none']).toMatch(/দেখাবে/);
  });

  it('draws figures with tabular digits', () => {
    expect(source).toContain("fontVariant: ['tabular-nums' as const]");
  });
});
