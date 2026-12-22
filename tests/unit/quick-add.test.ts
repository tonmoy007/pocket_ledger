import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Category } from '@/domain/category/category';
import { DEFAULT_CATEGORIES, UNTRACKED_CATEGORY_ID } from '@/domain/category/default-categories';
import { MAX_AMOUNT_MINOR } from '@/domain/money/money';
import {
  QUICK_ADD_LIMIT,
  offerableQuickAddItems,
  quickAddCategory,
  quickAddItemSchema,
  quickAddItemsSchema,
  quickAddNameKey,
  removeQuickAddItem,
  toQuickAddInput,
  upsertQuickAddItem,
  type QuickAddItem,
} from '@/domain/quick-add/quick-add';
import { defaultSettings } from '@/domain/settings/settings';
import { bn } from '@/localization/bn';
import { en } from '@/localization/en';
import { createSettingsService } from '@/services/settings-service';
import { useSettingsStore } from '@/stores/settings-store';

const CATEGORIES: Category[] = DEFAULT_CATEGORIES.filter((category) => category.id !== UNTRACKED_CATEGORY_ID).map((category) => ({
  ...category,
  isDefault: true,
  pinned: false,
}));

const item = (overrides: Partial<QuickAddItem> = {}): QuickAddItem => ({
  id: 'quick_lunch',
  name: 'Lunch',
  type: 'expense',
  categoryId: 'cat_food',
  defaultAmountMinor: 15_000,
  description: null,
  notes: null,
  ...overrides,
});

describe('Quick Add presets', () => {
  it('normalises the name and optional text', () => {
    const parsed = quickAddItemSchema.parse({ ...item(), name: '  Tea   stall  ', description: '   ', notes: '  with friends ' });
    expect(parsed).toMatchObject({ name: 'Tea stall', description: null, notes: 'with friends' });
    expect(quickAddNameKey('  Tea   STALL ')).toBe('tea stall');
  });

  it.each([
    ['empty name', { name: '   ' }],
    ['long name', { name: 'x'.repeat(41) }],
    ['zero amount', { defaultAmountMinor: 0 }],
    ['negative amount', { defaultAmountMinor: -500 }],
    ['fractional poisha', { defaultAmountMinor: 1.5 }],
    ['over the ledger maximum', { defaultAmountMinor: MAX_AMOUNT_MINOR + 1 }],
    ['empty category', { categoryId: '' }],
    ['unknown type', { type: 'transfer' }],
    ['unknown field', { extra: true }],
  ])('rejects %s', (_label, change) => {
    expect(quickAddItemSchema.safeParse({ ...item(), ...change }).success).toBe(false);
  });

  it('keeps ids and names unique and caps the list', () => {
    expect(quickAddItemsSchema.safeParse(Array.from({ length: QUICK_ADD_LIMIT }, (_, index) => item({ id: `q${index}`, name: `Item ${index}` }))).success).toBe(true);
    expect(quickAddItemsSchema.safeParse(Array.from({ length: QUICK_ADD_LIMIT + 1 }, (_, index) => item({ id: `q${index}`, name: `Item ${index}` }))).success).toBe(false);
    expect(quickAddItemsSchema.safeParse([item(), item({ name: 'Snack' })]).success).toBe(false);
    expect(quickAddItemsSchema.safeParse([item(), item({ id: 'quick_snack', name: ' lunch ' })]).success).toBe(false);
  });

  it('offers only presets whose live category exists and fits the type', () => {
    const items = [
      item(),
      item({ id: 'quick_salary', name: 'Salary', type: 'income', categoryId: 'cat_food' }),
      item({ id: 'quick_old', name: 'Old', categoryId: 'cat_gone' }),
      item({ id: 'quick_snack', name: 'Snack', categoryId: 'cat_other' }),
    ];
    const offered = offerableQuickAddItems(items, CATEGORIES);
    expect(offered.map((entry) => entry.item.id)).toEqual(['quick_lunch', 'quick_snack']);
    expect(offered[0]?.category.id).toBe('cat_food');
    const wrongType = items.find((entry) => entry.id === 'quick_salary');
    const missing = items.find((entry) => entry.id === 'quick_old');
    expect(wrongType === undefined ? null : quickAddCategory(wrongType, CATEGORIES)).toBeNull();
    expect(missing === undefined ? null : quickAddCategory(missing, CATEGORIES)).toBeNull();
  });

  it('adds, replaces and removes presets without touching other items', () => {
    const first = item();
    const snack = item({ id: 'quick_snack', name: 'Snack', categoryId: 'cat_other' });
    expect(upsertQuickAddItem([first], snack)).toEqual([first, snack]);
    expect(upsertQuickAddItem([first, snack], { ...snack, defaultAmountMinor: 5_000 })).toEqual([first, { ...snack, defaultAmountMinor: 5_000 }]);
    expect(removeQuickAddItem([first, snack], 'quick_lunch')).toEqual([snack]);
  });

  it('maps a preset to a manual entry, changing only the amount and date', () => {
    const preset = item({ description: 'Office lunch', notes: 'Team', sphere: 'business' });
    expect(toQuickAddInput(preset, 12_500, '2026-12-22', 'tx_1')).toEqual({
      id: 'tx_1',
      type: 'expense',
      amountMinor: 12_500,
      categoryId: 'cat_food',
      transactionDate: '2026-12-22',
      merchant: 'Lunch',
      description: 'Office lunch',
      notes: 'Team',
      sphere: 'business',
    });
    expect(toQuickAddInput(item(), 1, '2026-12-22', 'tx_2')).toMatchObject({ merchant: 'Lunch', description: null, notes: null });
  });

  it('saves through settings after validation and leaves the store alone on failure', async () => {
    useSettingsStore.setState({ ...defaultSettings('en'), hydrated: true });
    const writes: [string, unknown][] = [];
    const service = createSettingsService({
      readAll: async () => ({}),
      write: async (key, value) => {
        writes.push([key, value]);
      },
    });
    await service.setQuickAddItems([item()]);
    expect(writes).toEqual([['quickAddItems', [item()]]]);
    expect(useSettingsStore.getState().quickAddItems).toEqual([item()]);
    await expect(service.setQuickAddItems([item(), item({ id: 'second' })])).rejects.toThrow();
    await expect(service.setQuickAddItems([item({ defaultAmountMinor: 0 })])).rejects.toThrow();
    expect(useSettingsStore.getState().quickAddItems).toEqual([item()]);
  });

  it('localises every new Quick Add string in English and Bangla', () => {
    const keys = [
      'quick.group.presets',
      'quick.add.details',
      'quick.add.preset.onlyAmount',
      'quick.add.preset.missingCategory',
      'quickAdd.title',
      'quickAdd.intro',
      'quickAdd.empty',
      'quickAdd.empty.body',
      'quickAdd.add',
      'quickAdd.edit',
      'quickAdd.categoryMissing',
      'quickAdd.editor.name',
      'quickAdd.editor.category',
      'quickAdd.editor.amount',
      'quickAdd.editor.save',
      'quickAdd.saveError',
      'settings.quickAdd',
      'settings.quickAdd.body',
    ] as const;
    for (const key of keys) {
      expect(en[key].length).toBeGreaterThan(0);
      expect(bn[key].length).toBeGreaterThan(0);
    }
  });

  it('keeps the entry sheet amount-only for a preset and wires the detail icon and settings screen', () => {
    const root = join(__dirname, '..', '..');
    const capture = readFileSync(join(root, 'src', 'features', 'capture', 'capture-sheet.tsx'), 'utf8');
    const sheet = readFileSync(join(root, 'src', 'features', 'capture', 'quick-add-sheet.tsx'), 'utf8');
    const entry = readFileSync(join(root, 'src', 'features', 'transactions', 'entry-screen.tsx'), 'utf8');
    const settings = readFileSync(join(root, 'src', 'features', 'settings', 'settings-screen.tsx'), 'utf8');
    const quickAddSettings = readFileSync(join(root, 'src', 'features', 'settings', 'quick-add-screen.tsx'), 'utf8');

    expect(capture).toContain('capture-quick-');
    expect(capture).toContain('openQuickAddPreset');
    expect(capture).toContain('offerableQuickAddItems');
    expect(sheet).toContain('quick-add-details');
    expect(sheet).toContain('quick-add-preset-name');
    expect(sheet).toContain('toQuickAddInput');
    expect(sheet).toContain('quick.add.preset.onlyAmount');
    expect(sheet).toContain('preset === undefined ?');
    expect(entry).toContain('merchant: text(params.merchant');
    expect(entry).toContain("params.type === 'income' || params.type === 'expense'");
    expect(settings).toContain('settings-quick-add');
    expect(quickAddSettings).toContain('quick-add-editor-name');
    expect(quickAddSettings).toContain('quick-add-editor-amount');
    expect(quickAddSettings).toContain('quick-add-row-delete-');
  });
});
