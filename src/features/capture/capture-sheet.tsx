import { useRouter, type Href } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, IconButton, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { toLocalDate } from '@/domain/date/local-date';
import type { WorkflowRun } from '@/db/repositories/workflow-run-repository';
import { PressableScale } from '@/features/dashboard/motion';
import { useScanFlow } from '@/features/receipt/use-scan-flow';
import { formatCount, formatDate } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useWorkflowRunner } from '@/services/use-services';
import { useCaptureStore } from '@/stores/capture-store';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';
import { featureColors, type AppTheme } from '@/theme/theme';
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
 * The Capture sheet behind the + button: every way to add something, one tap each. Voice sits
 * on top (not built yet, so it says so), then six tiles, then a scan the app stopped during, if
 * there is one. Opening it changes no data.
 */
export function CaptureSheet() {
  const { t, language } = useTranslation();
  const theme = useTheme<AppTheme>();
  const colors = theme.colors;
  const feature = featureColors(theme);
  const router = useRouter();
  const view = useCaptureStore((state) => state.view);
  const close = useCaptureStore((state) => state.close);
  const openQuickAdd = useCaptureStore((state) => state.openQuickAdd);
  const runner = useWorkflowRunner();
  const flow = useScanFlow();
  const [resume, setResume] = useState<WorkflowRun | null>(null);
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

  const goTo = (href: Href) => {
    close();
    router.push(href);
  };

  const tiles: readonly Tile[] = [
    { key: 'quick-add', icon: 'plus', title: 'quick.tile.add', sub: 'quick.tile.add.sub', tone: (c) => ({ bg: c.primary, fg: c.onPrimary }), go: () => openQuickAdd('expense') },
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
    { key: 'bill', icon: 'receipt-text-check-outline', title: 'quick.tile.bill', sub: 'quick.tile.bill.sub', tone: (c) => ({ bg: c.expenseContainer, fg: c.onExpenseContainer }), go: () => goTo('/bills') },
    { key: 'income', icon: 'arrow-down', title: 'quick.tile.income', sub: 'quick.tile.income.sub', tone: (c) => ({ bg: c.incomeContainer, fg: c.onIncomeContainer }), go: () => openQuickAdd('income') },
    { key: 'baki', icon: 'account-cash-outline', title: 'quick.tile.baki', sub: 'quick.tile.baki.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/baki') },
    { key: 'pocket', icon: 'wallet-outline', title: 'quick.tile.pocket', sub: 'quick.tile.pocket.sub', tone: (c) => ({ bg: c.surfaceVariant, fg: c.onSurfaceVariant }), go: () => goTo('/pocket-check') },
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
        <IconButton icon="close" mode="outlined" accessibilityLabel={t('quick.sheet.close')} testID="capture-sheet-close" onPress={close} />
      </View>

      <TouchableRipple
        borderless
        rippleColor={SUBTLE_RIPPLE}
        style={[styles.voice, { backgroundColor: feature.surface }]}
        accessibilityRole="button"
        accessibilityLabel={`${t('quick.voice.title')}. ${t('quick.voice.body')}`}
        testID="capture-voice"
        onPress={() => goTo('/voice')}>
        <View style={styles.row}>
          <View style={[styles.mic, { backgroundColor: colors.primary }]}>
            <Icon source="microphone" size={22} color={colors.onPrimary} />
          </View>
          <View style={styles.flex}>
            <Text variant="titleSmall" style={{ color: feature.onSurface }}>
              {t('quick.voice.title')}
            </Text>
            <Text variant="bodySmall" style={{ color: feature.onSurface, opacity: 0.75 }}>
              {t('quick.voice.body')}
            </Text>
          </View>
        </View>
      </TouchableRipple>

      <View style={styles.grid}>
        {tiles.map((tile) => {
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
                  <Icon source={tile.icon} size={22} color={tone.fg} />
                </View>
                <Text variant="labelLarge" numberOfLines={1} style={styles.center}>
                  {t(tile.title)}
                </Text>
                <Text variant="bodySmall" numberOfLines={1} style={[styles.center, { color: colors.onSurfaceVariant }]}>
                  {t(tile.sub)}
                </Text>
              </PressableScale>
            </View>
          );
        })}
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

      <TouchableRipple rippleColor={SUBTLE_RIPPLE} style={styles.full} accessibilityRole="link" testID="capture-full-entry" onPress={() => goTo('/transaction/new')}>
        <View style={styles.row}>
          <Icon source="form-select" size={18} color={colors.primary} />
          <Text variant="labelLarge" style={{ color: colors.primary }}>
            {t('quick.full')}
          </Text>
        </View>
      </TouchableRipple>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  voice: { marginTop: 14, borderRadius: 20, padding: 12 },
  mic: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, marginHorizontal: -4 },
  cell: { width: '33.333%', padding: 4 },
  tile: { borderWidth: 1, borderRadius: 18, paddingVertical: 14, paddingHorizontal: 6, alignItems: 'center', gap: 6, minHeight: 112 },
  tileIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  resume: { marginTop: 10, borderWidth: 1, borderRadius: 18, padding: 12 },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 2 },
  full: { marginTop: 8, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
});
