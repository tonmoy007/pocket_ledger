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

function photosOf(run: WorkflowRun): string[] {
  const photos = run.refs.photos;
  return Array.isArray(photos) ? photos.filter((item): item is string => typeof item === 'string') : [];
}

/**
 * The Capture sheet behind the + button (D-295). From the bottom up, so nothing under the thumb
 * moves when saved entries or a stopped scan load in above: Voice as a quiet row until it ships
 * (UX-011), the four Manage links, three other ways to record, then Expense and Income as the two
 * large ones. Every row fills its columns. Opening it changes no data.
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

  /** The two large tiles: the keypad, for money out and money in. */
  const record: readonly Tile[] = [
    { key: 'quick-add', icon: 'plus', title: 'quick.tile.add', sub: 'quick.tile.add.sub', tone: (c) => ({ bg: c.primary, fg: c.onPrimary }), go: () => openQuickAdd('expense') },
    { key: 'income', icon: 'arrow-down', title: 'quick.tile.income', sub: 'quick.tile.income.sub', tone: (c) => ({ bg: c.incomeContainer, fg: c.onIncomeContainer }), go: () => openQuickAdd('income') },
  ];
  /** The other ways to record an entry. */
  const more: readonly Tile[] = [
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
    { key: 'full-entry', icon: 'form-select', title: 'quick.tile.full', sub: 'quick.tile.full.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/transaction/new') },
  ];
  /** Places to open. Four, so they fill one row. */
  const manage: readonly Tile[] = [
    { key: 'shopping', icon: 'cart-outline', title: 'quick.tile.shopping', sub: 'quick.tile.shopping.sub', tone: (c) => ({ bg: c.primaryContainer, fg: c.onPrimaryContainer }), go: () => goTo('/shopping') },
    { key: 'bill', icon: 'receipt-text-check-outline', title: 'quick.tile.bill', sub: 'quick.tile.bill.sub', tone: (c) => ({ bg: c.expenseContainer, fg: c.onExpenseContainer }), go: () => goTo('/bills') },
    { key: 'pocket', icon: 'wallet-outline', title: 'quick.tile.pocket', sub: 'quick.tile.pocket.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/pocket-check') },
    { key: 'baki', icon: 'account-cash-outline', title: 'quick.tile.baki', sub: 'quick.tile.baki.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/baki') },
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
        <IconButton hitSlop={8} icon="close" mode="outlined" style={styles.close} accessibilityLabel={t('quick.sheet.close')} testID="capture-sheet-close" onPress={close} />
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

      {presets.length > 0 ? (
        <View style={styles.presets} testID="capture-group-presets">
          <Text variant="labelMedium" accessibilityRole="header" style={[styles.label, { color: colors.onSurfaceVariant }]}>
            {t('quick.group.presets')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.bleed} contentContainerStyle={styles.presetRow}>
            {presets.map(({ item, category }) => {
              const shown = formatAmount(item.defaultAmountMinor, moneyFormat);
              return (
                <View key={item.id}>
                  <PressableScale
                    style={[styles.preset, { borderColor: colors.outlineVariant, backgroundColor: colors.surface }]}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${shown}`}
                    testID={`capture-quick-${item.id}`}
                    onPress={() => openQuickAddPreset(item.id, item.type)}>
                    <CategoryBadge icon={category.icon} color={category.color} size={32} />
                    <View style={styles.presetText}>
                      <Text variant="labelLarge" numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Text variant="bodySmall" numberOfLines={1} style={[styles.tabular, { color: colors.onSurfaceVariant }]}>
                        {shown}
                      </Text>
                    </View>
                  </PressableScale>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={[styles.columns, styles.section]} testID="capture-group-record">
        {record.map((tile) => {
          const tone = tile.tone(colors);
          return (
            <View key={tile.key} style={styles.flex}>
              <PressableScale
                style={[styles.large, { backgroundColor: tone.bg }]}
                accessibilityRole="button"
                accessibilityLabel={`${t(tile.title)}, ${t(tile.sub)}`}
                testID={`capture-${tile.key}`}
                onPress={tile.go}>
                <Icon source={tile.icon} size={24} color={tone.fg} />
                <View style={styles.flex}>
                  <Text variant="titleMedium" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: tone.fg }}>
                    {t(tile.title)}
                  </Text>
                  <Text variant="bodySmall" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: tone.fg }}>
                    {t(tile.sub)}
                  </Text>
                </View>
              </PressableScale>
            </View>
          );
        })}
      </View>

      <View style={[styles.columns, styles.under]} testID="capture-group-capture">
        {more.map((tile) => {
          const tone = tile.tone(colors);
          return (
            <View key={tile.key} style={styles.flex}>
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

      <View style={styles.section} testID="capture-group-manage">
        <Text variant="labelMedium" accessibilityRole="header" style={[styles.label, { color: colors.onSurfaceVariant }]}>
          {t('quick.group.manage')}
        </Text>
        <View style={styles.links}>
          {manage.map((tile) => {
            const tone = tile.tone(colors);
            return (
              <View key={tile.key} style={styles.flex}>
                <PressableScale
                  style={styles.link}
                  accessibilityRole="button"
                  accessibilityLabel={`${t(tile.title)}, ${t(tile.sub)}`}
                  testID={`capture-${tile.key}`}
                  onPress={tile.go}>
                  <View style={[styles.linkIcon, { backgroundColor: tone.bg }]}>
                    <Icon source={tile.icon} size={22} color={tone.fg} />
                  </View>
                  <Text variant="labelMedium" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.center}>
                    {t(tile.title)}
                  </Text>
                </PressableScale>
              </View>
            );
          })}
        </View>
      </View>

      <TouchableRipple
        borderless
        rippleColor={SUBTLE_RIPPLE}
        style={styles.voice}
        accessibilityRole="button"
        accessibilityLabel={`${t('quick.tile.voice')}, ${t('quick.tile.voice.sub')}`}
        testID="capture-voice"
        onPress={() => goTo('/voice')}>
        <View style={styles.voiceRow}>
          <Icon source="microphone" size={18} color={colors.onSurfaceVariant} />
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {`${t('quick.tile.voice')} · ${t('quick.tile.voice.sub')}`}
          </Text>
        </View>
      </TouchableRipple>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  close: { margin: 0 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  section: { marginTop: 16 },
  presets: { marginTop: 12 },
  under: { marginTop: 8 },
  label: { marginBottom: 6 },
  // Each row is its own View with flex: 1 columns (docs/ui-rules.md, D-281).
  columns: { flexDirection: 'row', gap: 8 },
  // The row of saved entries runs to the screen edges, so a cut one shows there is more.
  bleed: { marginHorizontal: -20 },
  presetRow: { gap: 8, paddingHorizontal: 20 },
  preset: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, maxWidth: 200, borderWidth: 1, borderRadius: 26, paddingLeft: 9, paddingRight: 16 },
  presetText: { flexShrink: 1 },
  large: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 16 },
  tile: { borderWidth: 1, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center', gap: 3 },
  tileIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  links: { flexDirection: 'row' },
  link: { alignItems: 'center', gap: 6, paddingVertical: 4, paddingHorizontal: 2 },
  linkIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  voice: { marginTop: 8, borderRadius: 12 },
  voiceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48 },
  resume: { marginTop: 12, borderWidth: 1, borderRadius: 16, padding: 12 },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
});
