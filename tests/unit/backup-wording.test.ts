import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { en, type TranslationKey } from '@/localization/en';

const read = (path: string) => readFileSync(join(__dirname, '../../src/features', path), 'utf8');
const SCREENS = ['backup/backup-screen.tsx', 'backup/csv-export.tsx', 'reports/reports-screen.tsx'].map(read).join('\n');

const COUNTED: readonly TranslationKey[] = [
  'backup.create.done',
  'backup.save.done',
  'backup.restore.entries',
  'backup.restore.receipts',
  'backup.restore.done',
  'backup.csv.done',
  'backup.csv.saved',
  'reports.export.body',
];

describe('backup and export wording for one entry', () => {
  it.each(COUNTED)('%s has a singular text and the screen picks it', (key) => {
    const single = `${key}.one`;
    expect(en).toHaveProperty([single]);
    expect(en[single as TranslationKey]).not.toMatch(/\{(count|n)\} (entries|receipts)/);
    expect(SCREENS).toContain(`=== 1 ? '${single}' : '${key}'`);
  });

  it('texts with two counts do not depend on a plural', () => {
    expect(en['backup.restore.confirm.body']).not.toMatch(/entries/);
    expect(en['cleanup.done']).not.toMatch(/\} (entries|history records)/);
    expect(en['cleanup.counts']).not.toMatch(/\} (deleted entries|removed receipt links|history records)/);
  });
});
