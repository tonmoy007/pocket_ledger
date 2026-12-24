import { useRouter, type Href } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon, IconButton, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import type { Category } from '@/domain/category/category';
import { toLocalDate } from '@/domain/date/local-date';
import { formatAmount } from '@/domain/money/money';
import { offerableQuickAddItems } from '@/domain/quick-add/quick-add';
import type { WorkflowRun } from '@/db/repositories/workflow-run-repository';
import { CategoryBadge } from '@/features/categories/category-badge';
import { PressableScale } from '@/features/dashboard/motion';
import { useScanFlow } from '@/features/receipt/use-scan-flow';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useLedgerService, useWorkflowRunner } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { useSettingsStore } from '@/stores/settings-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';
import { type AppTheme } from '@/theme/theme';
import { systemClock } from '@/utils/clock';

type IconName = ComponentProps<typeof Icon>['source'];
type Colors = AppTheme['colors'];

interface Tile {
  readonly key: string;
  readonly icon: IconName;
  readonly title: TranslationKey;
  readonly sub: TranslationKey;
  readonly tone: (colors: Colors) => { readonly bg: string; readonly fg: string };
  readonly go: () => void;
}

interface Group {
  readonly key: string;
  readonly label: TranslationKey;
  readonly tiles: readonly Tile[];
}

function photosOf(run: WorkflowRun): string[] {
  const photos = run.refs.photos;
  return Array.isArray(photos) ? photos.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * The Capture sheet behind the + button, grouped by task (UX-023): Record, Capture, Assist and
 * Manage. Voice is a quiet Assist tile until it ships (UX-011). A scan the app stopped during,
 * if any, sits below. Opening it changes no data.
 */
export function CaptureSheet() {
  const { t, language, moneyFormat } = useTranslation();
  const theme = useTheme<AppTheme>();
  const colors = theme.colors;
  const router = useRouter();
  const view = useCaptureStore((state) => state.view);
  const close = useCaptureStore((state) => state.close);
  const openQuickAdd = useCaptureStore((state) => state.openQuickAdd);
  const openQuickAddPreset = useCaptureStore((state) => state.openQuickAddPreset);
  const quickAddItems = useSettingsStore((state) => state.quickAddItems);
  const ledger = useLedgerService();
  const runner = useWorkflowRunner();
  const flow = useScanFlow();
  const [resume, setResume] = useState<WorkflowRun | null>(null);
  const [categories, setCategories] = useState<readonly Category[] | null>(null);
  const visible = view.kind === 'capture';

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    runner.resumable().then(
      (runs) => {
        if (!cancelled) setResume(runs[0] ?? null);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [visible, runner]);

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    ledger.listCategories().then(
      (list) => {
        if (!cancelled) setCategories(list);
      },
      () => {
        if (!cancelled) setCategories([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [visible, ledger, quickAddItems]);

  const presets = categories === null ? [] : offerableQuickAddItems(quickAddItems, categories);

  const goTo = (href: Href) => {
    close();
    router.push(href);
  };

  const groups: readonly Group[] = [
    {
      key: 'record',
      label: 'quick.group.record',
      tiles: [
        { key: 'quick-add', icon: 'plus', title: 'quick.tile.add', sub: 'quick.tile.add.sub', tone: (c) => ({ bg: c.primary, fg: c.onPrimary }), go: () => openQuickAdd('expense') },
        { key: 'income', icon: 'arrow-down', title: 'quick.tile.income', sub: 'quick.tile.income.sub', tone: (c) => ({ bg: c.incomeContainer, fg: c.onIncomeContainer }), go: () => openQuickAdd('income') },
        { key: 'full-entry', icon: 'form-select', title: 'quick.tile.full', sub: 'quick.tile.full.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/transaction/new') },
      ],
    },
    {
      key: 'capture',
      label: 'quick.group.capture',
      tiles: [
        {
          key: 'scan',
          icon: 'line-scan',
          title: 'quick.tile.scan',
          sub: 'quick.tile.scan.sub',
          tone: (c) => ({ bg: c.pendingContainer, fg: c.onPendingContainer }),
          // The Scan screen offers the camera and photos already taken.
          go: () => {
            useReceiptScanStore.getState().setTarget(null);
            close();
            router.navigate('/scan');
          },
        },
        {
          key: 'invoice',
          icon: 'file-document-outline',
          title: 'quick.tile.invoice',
          sub: 'quick.tile.invoice.sub',
          tone: (c) => ({ bg: c.pendingContainer, fg: c.onPendingContainer }),
          // The guided camera: move down the receipt, overlapping the last lines.
          go: () => {
            useReceiptScanStore.getState().setTarget(null);
            close();
            router.push('/receipt/capture');
          },
        },
      ],
    },
    {
      key: 'assist',
      label: 'quick.group.assist',
      tiles: [
        { key: 'voice', icon: 'microphone', title: 'quick.tile.voice', sub: 'quick.tile.voice.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/voice') },
      ],
    },
    {
      key: 'manage',
      label: 'quick.group.manage',
      tiles: [
        { key: 'shopping', icon: 'cart-outline', title: 'quick.tile.shopping', sub: 'quick.tile.shopping.sub', tone: (c) => ({ bg: c.primaryContainer, fg: c.onPrimaryContainer }), go: () => goTo('/shopping') },
        { key: 'bill', icon: 'receipt-text-check-outline', title: 'quick.tile.bill', sub: 'quick.tile.bill.sub', tone: (c) => ({ bg: c.expenseContainer, fg: c.onExpenseContainer }), go: () => goTo('/bills') },
        { key: 'pocket', icon: 'wallet-outline', title: 'quick.tile.pocket', sub: 'quick.tile.pocket.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/pocket-check') },
        { key: 'baki', icon: 'account-cash-outline', title: 'quick.tile.baki', sub: 'quick.tile.baki.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/baki') },
      ],
    },
  ];

  const today = formatDate(toLocalDate(systemClock()), language);
  const photos = resume === null ? [] : photosOf(resume);

  return (
    <BottomSheet visible={visible} onDismiss={close} testID="capture-sheet" accessibilityLabel={t('quick.sheet.close')}>
      <View style={styles.header}>
        <View style={styles.flex}>
          <Text variant="titleLarge" accessibilityRole="header">
            {t('quick.sheet.title')}
          </Text>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {t('quick.sheet.subtitle', { date: today })}
          </Text>
        </View>
        <IconButton hitSlop={8} icon="close" mode="outlined" accessibilityLabel={t('quick.sheet.close')} testID="capture-sheet-close" onPress={close} />
      </View>

      <View style={styles.groups}>
        {presets.length > 0 ? (
          <View style={styles.group} testID="capture-group-presets">
            <Text variant="labelMedium" accessibilityRole="header" style={[styles.groupLabel, { color: colors.onSurfaceVariant }]}>
              {t('quick.group.presets')}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
              {presets.map(({ item, category }) => {
                const shown = formatAmount(item.defaultAmountMinor, moneyFormat);
                return (
                  <PressableScale
                    key={item.id}
                    style={[styles.preset, { borderColor: colors.outlineVariant, backgroundColor: colors.surface }]}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${shown}`}
                    testID={`capture-quick-${item.id}`}
                    onPress={() => openQuickAddPreset(item.id, item.type)}>
                    <CategoryBadge icon={category.icon} color={category.color} size={30} />
                    <Text variant="labelLarge" numberOfLines={1} style={styles.presetName}>
                      {item.name}
                    </Text>
                    <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
                      {shown}
                    </Text>
                  </PressableScale>
                );
              })}
            </ScrollView>
          </View>
        ) : null}
        {groups.map((group) => (
          <View key={group.key} style={styles.group} testID={`capture-group-${group.key}`}>
            <Text variant="labelMedium" accessibilityRole="header" style={[styles.groupLabel, { color: colors.onSurfaceVariant }]}>
              {t(group.label)}
            </Text>
            <View style={styles.grid}>
              {group.tiles.map((tile) => {
                const tone = tile.tone(colors);
                return (
                  <View key={tile.key} style={styles.cell}>
                    <PressableScale
                      style={[styles.tile, { borderColor: colors.outlineVariant, backgroundColor: colors.surface }]}
                      accessibilityRole="button"
                      accessibilityLabel={`${t(tile.title)}, ${t(tile.sub)}`}
                      testID={`capture-${tile.key}`}
                      onPress={tile.go}>
                      <View style={[styles.tileIcon, { backgroundColor: tone.bg }]}>
                        <Icon source={tile.icon} size={20} color={tone.fg} />
                      </View>
                      <Text variant="labelLarge" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.center}>
                        {t(tile.title)}
                      </Text>
                      <Text
                        variant="bodySmall"
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.8}
                        style={[styles.center, { color: colors.onSurfaceVariant }]}>
                        {t(tile.sub)}
                      </Text>
                    </PressableScale>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </View>

      {resume !== null ? (
        <TouchableRipple
          borderless
          rippleColor={SUBTLE_RIPPLE}
          style={[styles.resume, { borderColor: colors.outlineVariant }]}
          accessibilityRole="button"
          testID="capture-resume"
          onPress={() => {
            const run = resume;
            setResume(null);
            close();
            void runner.finish(run.id, 'discarded', 'resumed').catch(() => undefined);
            flow.start(photos, { reorder: false, from: 'tab' });
          }}>
          <View style={styles.row}>
            <View style={[styles.bar, { backgroundColor: colors.pending }]} />
            <View style={styles.flex}>
              <Text variant="titleSmall">{t('quick.resume.title')}</Text>
              <Text variant="bodySmall" style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
                {t('quick.resume.body', { count: formatCount(photos.length, language) })}
              </Text>
            </View>
            <Icon source="arrow-right" size={20} color={colors.onSurfaceVariant} />
          </View>
        </TouchableRipple>
      ) : null}

    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  groups: { marginTop: 8 },
  group: { marginTop: 6 },
  groupLabel: { marginLeft: 4, marginBottom: 2 },
  presetRow: { gap: 8, paddingHorizontal: 4, paddingVertical: 2 },
  preset: { width: 108, borderWidth: 1, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center', gap: 3 },
  presetName: { textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  cell: { width: '33.333%', padding: 4 },
  tile: { borderWidth: 1, borderRadius: 16, paddingVertical: 8, paddingHorizontal: 4, alignItems: 'center', gap: 3, minHeight: 86 },
  tileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  resume: { marginTop: 8, borderWidth: 1, borderRadius: 18, padding: 12 },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
});
