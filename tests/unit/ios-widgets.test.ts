import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import appConfig from '../../app.json';
import packageJson from '../../package.json';
import { parseQuickAddLink } from '@/domain/widgets/widget-link';
import { translate } from '@/localization/i18n';
import { quickAddProps, todayTimeline } from '@/services/ios-widgets/timeline';
import { widgetBridge } from '@/services/widget-bridge.ios';
import { buildWidgetSnapshot, WIDGET_DAYS } from '@/services/widget-snapshot';
import { WIDGET_PALETTES } from '@/theme/widget-colors';

type Entry = { readonly date?: Date; readonly props: Record<string, unknown> };
interface MockWidget {
  /** The widget's function as text, which is how the iPhone gets it. */
  readonly layout: string;
  sent: readonly Entry[];
}
interface Node {
  readonly type: string;
  readonly props: { readonly children?: unknown; readonly modifiers?: readonly { readonly name: string; readonly args: readonly unknown[] }[] } & Record<string, unknown>;
}

jest.mock('expo-widgets', () => {
  const mockWidgets: Record<string, MockWidget> = {};
  return {
    mockWidgets,
    createWidget: (name: string, layout: string, props: Record<string, unknown>) => {
      const widget: MockWidget = { layout, sent: [{ props }] };
      mockWidgets[name] = widget;
      return {
        updateTimeline: (entries: readonly Entry[]) => {
          widget.sent = entries;
        },
        updateSnapshot: (next: Record<string, unknown>) => {
          widget.sent = [{ props: next }];
        },
      };
    },
  };
});
jest.mock('@expo/ui/swift-ui', () => ({}));
jest.mock('@expo/ui/swift-ui/modifiers', () => ({}));
const { mockWidgets } = jest.requireMock<{ mockWidgets: Record<string, MockWidget> }>('expo-widgets');

const VIEWS = ['HStack', 'VStack', 'Text', 'Image', 'Spacer', 'ProgressView', 'Link'];
const MODIFIERS = [
  'accessibilityElement', 'accessibilityLabel', 'background', 'containerBackground', 'dynamicTypeSize', 'font', 'foregroundStyle', 'frame',
  'lineLimit', 'minimumScaleFactor', 'monospacedDigit', 'padding', 'privacySensitive', 'tint', 'widgetURL',
];

/** Runs a widget as the iPhone does: from its text, with only the views and modifiers in reach. */
function render(name: string, props: Record<string, unknown>, environment: Record<string, unknown>): Node[] {
  const jsx = (type: string, nodeProps: Record<string, unknown>) => ({ type, props: nodeProps });
  const scope: Record<string, unknown> = { _jsx: jsx, _jsxs: jsx, shapes: { roundedRectangle: () => 'roundedRectangle' } };
  for (const view of VIEWS) scope[view] = view;
  for (const modifier of MODIFIERS) scope[modifier] = (...args: unknown[]) => ({ name: modifier, args });
  const layout = mockWidgets[name]?.layout;
  if (layout === undefined) throw new Error(`${name} was not created`);
  const run = new Function(...Object.keys(scope), `'use strict'; return (${layout});`)(...Object.values(scope)) as (p: unknown, e: unknown) => Node;
  const flat = (node: unknown): Node[] => {
    if (Array.isArray(node)) return node.flatMap(flat);
    if (typeof node !== 'object' || node === null) return [];
    return [node as Node, ...flat((node as Node).props.children)];
  };
  return flat(run(props, environment));
}

const texts = (nodes: readonly Node[]) => nodes.filter((node) => node.type === 'Text').map((node) => node.props.children);
const modifier = (node: Node | undefined, name: string) => node?.props.modifiers?.find((item) => item.name === name)?.args[0];
const links = (nodes: readonly Node[]) => nodes.filter((node) => node.type === 'Link').map((node) => node.props.destination);

function snapshot(showAmounts: boolean) {
  return buildWidgetSnapshot({
    days: Array.from({ length: WIDGET_DAYS }, (_, index) => ({
      date: ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'][index] ?? '',
      spentMinor: index === 0 ? 123_400 : 0,
      count: index === 0 ? 3 : 0,
      monthExpenseMinor: 7_500_000,
      monthIncomeMinor: 10_000_000,
    })),
    offers: [
      {
        item: { id: 'tea-1', name: 'Tea', type: 'expense', categoryId: 'cat_food', defaultAmountMinor: 2_000, description: null, notes: null },
        category: { id: 'cat_food', icon: 'tea' },
      } as never,
    ],
    showAmounts,
    moneyFormat: { language: 'en', symbol: '৳', currency: 'BDT' },
    t: (key, params) => translate('en', key, params),
  });
}

const SMALL = { widgetFamily: 'systemSmall', colorScheme: 'light', widgetRenderingMode: 'fullColor' };
const MEDIUM = { ...SMALL, widgetFamily: 'systemMedium' };
const sent = (name: string) => mockWidgets[name]?.sent ?? [];

describe('iPhone widget timeline', () => {
  it('has one entry per prepared day, from its midnight, then asks for the app', () => {
    const timeline = todayTimeline(snapshot(true), WIDGET_PALETTES);
    expect(timeline).toHaveLength(WIDGET_DAYS + 1);
    expect(timeline[0]?.date).toEqual(new Date(2026, 11, 27));
    expect(timeline[5]?.date).toEqual(new Date(2027, 0, 1));
    expect(timeline.at(-1)).toMatchObject({ date: new Date(2027, 0, 3), props: { state: 'open', digits: '' } });
    expect(timeline[0]?.props).toMatchObject({ state: 'day', symbol: '৳', fill: 0.75, tone: 'warning' });
  });

  it('hands over no amount while amounts are hidden', async () => {
    await widgetBridge?.setSnapshot(JSON.stringify(snapshot(false)));
    const stored = JSON.stringify([sent('TodayWidget'), sent('QuickAddWidget')]);
    expect(stored).not.toMatch(/1,234|75,000|100,000|123400|7500000/);
    expect(stored).toContain('3 entries today');
  });

  it('has no null or undefined, which the iPhone cannot store', async () => {
    const check = (value: unknown): void => {
      expect(value).not.toBeNull();
      expect(value).not.toBeUndefined();
      if (typeof value === 'object') Object.values(value as object).forEach(check);
    };
    for (const showAmounts of [true, false]) todayTimeline(snapshot(showAmounts), WIDGET_PALETTES).forEach(({ props }) => check(props));
    check(quickAddProps(snapshot(true), WIDGET_PALETTES));
    // What the widgets are created with, before the app has prepared anything.
    await widgetBridge?.clear();
    check([sent('TodayWidget'), sent('QuickAddWidget')]);
  });

  it('removes every figure when the text cannot be prepared', async () => {
    await widgetBridge?.setSnapshot(JSON.stringify(snapshot(true)));
    expect(JSON.stringify(sent('TodayWidget'))).toContain('1,234');
    await widgetBridge?.clear();
    expect(sent('TodayWidget')).toEqual([{ props: expect.objectContaining({ state: 'open', digits: '' }) }]);
    expect(sent('QuickAddWidget')).toEqual([{ props: expect.objectContaining({ items: [] }) }]);
  });
});

it('lets the app open when the widgets cannot be set up', () => {
  jest.resetModules();
  jest.doMock('expo-widgets', () => ({
    createWidget: () => {
      throw new Error('storage');
    },
  }));
  expect(jest.requireActual<typeof import('@/services/widget-bridge.ios')>('@/services/widget-bridge.ios').widgetBridge).toBeNull();
});

describe('iPhone widgets as the iPhone runs them', () => {
  const day = (showAmounts: boolean) => ({ ...todayTimeline(snapshot(showAmounts), WIDGET_PALETTES)[0]?.props });
  const quick = () => ({ ...quickAddProps(snapshot(true), WIDGET_PALETTES) });

  it('shows today at both sizes, with the amount marked private and one sentence for VoiceOver', () => {
    const small = render('TodayWidget', day(true), SMALL);
    expect(texts(small)).toEqual(['Spent today', '৳', '1,234', 'Month: 75% of income']);
    expect(links(small)).toEqual([]);
    expect(small.find((node) => node.type === 'ProgressView')?.props.value).toBe(0.75);
    expect(small.filter((node) => node.props.modifiers?.some(({ name }) => name === 'privacySensitive'))).toHaveLength(1);
    expect(small.map((node) => modifier(node, 'accessibilityLabel')).filter(Boolean)).toEqual([snapshot(true).days[0]?.spoken]);

    const medium = render('TodayWidget', day(true), MEDIUM);
    expect(texts(medium)).toEqual(['Spent today', '৳', '1,234', 'This month ৳75,000', '75% of this month’s income']);
    expect(links(medium)).toEqual(['pocketledger://quick-add?type=expense', 'pocketledger://receipt/capture']);
  });

  it('shows the entry count in place of a hidden amount', () => {
    expect(texts(render('TodayWidget', day(false), SMALL))).toEqual(['Spent today', '৳', '••••', '3 entries today', 'Month: 75% of income']);
  });

  it('asks for the app when no prepared day is left, and still adds an expense', () => {
    const props = { ...todayTimeline(snapshot(true), WIDGET_PALETTES).at(-1)?.props };
    expect(texts(render('TodayWidget', props, SMALL))).toEqual(['Open Pocket Ledger to update']);
    const medium = render('TodayWidget', props, MEDIUM);
    expect(texts(medium)).toEqual(['Open Pocket Ledger to update', 'You can still add an expense.']);
    expect(links(medium)).toContain('pocketledger://quick-add?type=expense');
  });

  it('opens the right place from Quick add, and never carries an amount', () => {
    const small = render('QuickAddWidget', quick(), SMALL);
    expect(modifier(small[0], 'widgetURL')).toBe('pocketledger://quick-add?type=expense');
    const targets = links(render('QuickAddWidget', quick(), MEDIUM)) as string[];
    expect(targets.map((target) => parseQuickAddLink(target))).toEqual([{ type: 'expense' }, null, { type: 'income' }, { type: 'expense', presetId: 'tea-1' }]);
    expect(targets[1]).toBe('pocketledger://receipt/capture');
  });

  it.each(['TodayWidget', 'QuickAddWidget'])('%s follows dark mode, and keeps its buttons readable on a tinted home screen', (name) => {
    const props = name === 'TodayWidget' ? day(true) : quick();
    const dark = render(name, props, { ...MEDIUM, colorScheme: 'dark' });
    expect(modifier(dark[0], 'containerBackground')).toBe(WIDGET_PALETTES.dark.surface);
    const fills = (nodes: readonly Node[]) => nodes.map((node) => modifier(node, 'background')).filter(Boolean);
    expect(fills(dark)).toContain(WIDGET_PALETTES.dark.primary);
    expect(new Set(fills(render(name, props, { ...MEDIUM, widgetRenderingMode: 'accented' })))).toEqual(new Set(['#FFFFFF33']));
  });
});

describe('iPhone widget set-up', () => {
  it('uses the colours of the Android widgets', () => {
    for (const [folder, palette] of [['values', WIDGET_PALETTES.light], ['values-night', WIDGET_PALETTES.dark]] as const) {
      const xml = readFileSync(join(__dirname, `../../modules/pocket-widgets/android/src/main/res/${folder}/pocket_widget_colors.xml`), 'utf8');
      const color = (name: string) => new RegExp(`"pocket_widget_${name}">([^<]+)<`).exec(xml)?.[1];
      expect(palette).toEqual({
        surface: color('surface'),
        text: color('on_surface'),
        muted: color('muted'),
        primary: color('primary'),
        onPrimary: color('on_primary'),
        tonal: color('tonal'),
        onTonal: color('on_tonal'),
        success: color('success'),
        warning: color('warning'),
        danger: color('danger'),
        empty: color('outline'),
      });
    }
  });

  it('names the widgets as app.json does, and stays out of the Android app', () => {
    const plugins = appConfig.expo.plugins as (string | [string, Record<string, unknown>])[];
    const index = plugins.findIndex((plugin) => plugin[0] === 'expo-widgets');
    const options = plugins[index]?.[1] as { enableAndroid: boolean; groupIdentifier: string; widgets: { name: string }[] };
    expect(options.widgets.map(({ name }) => name)).toEqual(Object.keys(mockWidgets));
    expect(options.groupIdentifier).toBe(`group.${appConfig.expo.ios.bundleIdentifier}`);
    expect(options.enableAndroid).toBe(false);
    expect(packageJson.expo.autolinking.android.exclude).toEqual(['expo-widgets', '@expo/ui']);
    // Expo runs plugins last to first: this one must find the widget target already made.
    expect(plugins.indexOf('./plugins/with-widget-signing')).toBeLessThan(index);
  });
});
