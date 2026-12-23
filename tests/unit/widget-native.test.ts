import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CATEGORY_ICONS } from '@/domain/category/category-style';
import { DEFAULT_CATEGORIES } from '@/domain/category/default-categories';
import { DEVICE_ONLY_SETTING_KEYS } from '@/db/backup-tables';
import { bn } from '@/localization/bn';
import { en, type TranslationKey } from '@/localization/en';
import { darkTheme, lightTheme, type AppTheme } from '@/theme/theme';

/** Guards the Android side of the home screen widgets (`modules/pocket-widgets`) without a build. */
const MAIN = join(__dirname, '../../modules/pocket-widgets/android/src/main');
const read = (path: string) => readFileSync(join(MAIN, path), 'utf8');
const KOTLIN = 'java/com/tonmoy007/pocketledger/widgets';

const values = (path: string, tag: string) =>
  Object.fromEntries([...read(path).matchAll(new RegExp(`<${tag} name="pocket_widget_(\\w+)">([^<]+)</${tag}>`, 'g'))].map((match) => [match[1], match[2]]));

describe('widget module', () => {
  it.each<[string, AppTheme]>([
    ['values', lightTheme],
    ['values-night', darkTheme],
  ])('uses the theme colours in %s', (folder, { colors }) => {
    expect(values(`res/${folder}/pocket_widget_colors.xml`, 'color')).toMatchObject({
      primary: colors.primary,
      on_primary: colors.onPrimary,
      tonal: colors.secondaryContainer,
      on_tonal: colors.onSecondaryContainer,
      success: colors.income,
      warning: colors.pending,
      danger: colors.expense,
    });
  });

  it.each([
    ['values', en],
    ['values-bn', bn],
  ])('uses the app wording in %s', (folder, dictionary) => {
    const strings = values(`res/${folder}/pocket_widget_strings.xml`, 'string');
    const pairs: readonly [string, TranslationKey][] = [
      ['today', 'widget.name.today'],
      ['quick_add', 'widget.name.quick_add'],
      ['spent_today', 'widget.spentToday'],
      ['expense', 'widget.expense'],
      ['scan', 'widget.scan'],
      ['income', 'widget.income'],
      ['add_expense', 'widget.addExpense'],
      ['scan_receipt', 'widget.scanReceipt'],
      ['add_income', 'widget.addIncome'],
      ['open_title', 'widget.open.title'],
      ['open_body', 'widget.open.body'],
    ];
    for (const [name, key] of pairs) expect({ name, text: strings[name] }).toEqual({ name, text: dictionary[key] });
  });

  it('has a drawing for every category icon', () => {
    const map = read(`${KOTLIN}/WidgetIcons.kt`);
    for (const icon of [...CATEGORY_ICONS, ...DEFAULT_CATEGORIES.map((category) => category.icon)]) {
      const drawable = `pocket_widget_icon_category_${icon.replace(/-/g, '_')}`;
      expect(map).toContain(`"${icon}" -> R.drawable.${drawable}\n`);
      expect(existsSync(join(MAIN, `res/drawable/${drawable}.xml`))).toBe(true);
    }
  });

  it('asks for no permission and opens no receiver to other apps', () => {
    const manifest = read('AndroidManifest.xml');
    expect(manifest).not.toContain('uses-permission');
    expect(manifest.match(/<receiver/g)).toHaveLength(3);
    expect(manifest.match(/android:exported="false"/g)).toHaveLength(3);
  });

  it('has a picture for launchers that ignore the preview layout, and asks for no more rows than it needs', () => {
    // Launchers without target cells count rows as (height + 30) / 70, rounded up.
    const rows = { quick_add: 1, today: 2 };
    for (const [name, count] of Object.entries(rows)) {
      for (const folder of ['xml', 'xml-v36']) {
        const info = read(`res/${folder}/pocket_widget_${name}_info.xml`);
        expect(info).toContain(`android:previewImage="@drawable/pocket_widget_preview_${name}"`);
        expect(info).toContain(`android:targetCellHeight="${count}"`);
        expect(Math.ceil((Number(/minHeight="(\d+)dp"/.exec(info)?.[1]) + 30) / 70)).toBe(count);
      }
    }
  });

  it('stays off the lock screen', () => {
    for (const name of ['quick_add', 'today']) expect(read(`res/xml-v36/pocket_widget_${name}_info.xml`)).toContain('android:widgetCategory="home_screen|not_keyguard"');
  });

  it('logs nothing and stores nothing in plain preferences', () => {
    for (const file of readdirSync(join(MAIN, KOTLIN))) expect(read(`${KOTLIN}/${file}`)).not.toMatch(/\bLog\.|println|SharedPreferences/);
  });

  it('keeps Show amounts on this phone', () => {
    expect(DEVICE_ONLY_SETTING_KEYS).toContain('widgetAmounts');
  });
});
