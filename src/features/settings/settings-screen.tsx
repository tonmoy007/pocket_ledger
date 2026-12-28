import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { HelperText, Icon, List, SegmentedButtons, Switch, Text, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import { ActionButton } from '@/components/action-button';
import { KeyboardScrollView } from '@/components/keyboard-scroll-view';
import { useDatabase } from '@/db/database-provider';
import { insertBulkTransactions } from '@/db/dev-bulk-insert';
import { timeHomeAndReports, type Timing } from '@/dev/home-timing';
import { makeSampleEntries, makeSampleTransactions } from '@/dev/sample-entries';
import { resolveWeekStart } from '@/domain/dashboard/dashboard';
import { toLocalDate } from '@/domain/date/local-date';
import { languageSchema, themeModeSchema, weekStartSchema } from '@/domain/settings/settings';
import { formatCount, formatWeekdayShort } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService, useTransactionServices } from '@/services/use-services';
import { widgetBridge } from '@/services/widget-bridge';
import { useSettingsStore } from '@/stores/settings-store';
import { getDeviceFirstWeekday } from '@/localization/device-language';
import { systemClock, toUtcTimestamp } from '@/utils/clock';

import { CurrencySection } from './currency-section';
import { OpeningBalanceSection } from './opening-balance-section';

export function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const { encryption, schemaVersion } = useDatabase();
  const language = useSettingsStore((state) => state.language);
  const themeMode = useSettingsStore((state) => state.themeMode);
  const deleteReceiptImages = useSettingsStore((state) => state.deleteReceiptImagesAfterSave);
  const weekStart = useSettingsStore((state) => state.weekStart);
  const businessMode = useSettingsStore((state) => state.businessMode);
  const worthItCard = useSettingsStore((state) => state.worthItCard);
  const storyDay = useSettingsStore((state) => state.storyDay);
  const [saveFailed, setSaveFailed] = useState(false);
  const router = useRouter();

  const persist = (task: Promise<void>) => {
    setSaveFailed(false);
    task.catch(() => setSaveFailed(true));
  };

  return (
    <KeyboardScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      <List.Item
        title={t('settings.categories')}
        description={t('settings.categories.body')}
        left={(props) => <List.Icon {...props} icon="shape-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-categories"
        onPress={() => router.push('/settings/categories')}
      />
      <List.Item
        title={t('hub.items.title')}
        description={t('hub.items.body')}
        left={(props) => <List.Icon {...props} icon="basket-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-items"
        onPress={() => router.push('/shopping/items')}
      />
      <List.Item
        title={t('settings.limits')}
        description={t('settings.limits.body')}
        left={(props) => <List.Icon {...props} icon="gauge" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-limits"
        onPress={() => router.push('/settings/limits')}
      />
      <List.Item
        title={t('settings.quickAdd')}
        description={t('settings.quickAdd.body')}
        left={(props) => <List.Icon {...props} icon="lightning-bolt-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-quick-add"
        onPress={() => router.push('/settings/quick-add')}
      />
      {widgetBridge === null ? null : (
        <List.Item
          title={t('widget.settings.title')}
          description={t('widget.settings.body')}
          left={(props) => <List.Icon {...props} icon="widgets-outline" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
          testID="settings-widgets"
          onPress={() => router.push('/settings/widgets')}
        />
      )}
      <List.Item
        title={t('settings.learned')}
        description={t('settings.learned.body')}
        left={(props) => <List.Icon {...props} icon="school-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-learned"
        onPress={() => router.push('/settings/learned')}
      />
      <List.Item
        title={t('settings.bills')}
        description={t('settings.bills.body')}
        left={(props) => <List.Icon {...props} icon="calendar-sync-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-bills"
        onPress={() => router.push('/bills')}
      />
      <List.Item
        title={t('settings.plan')}
        description={t('settings.plan.body')}
        left={(props) => <List.Icon {...props} icon="chart-donut" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-plan"
        onPress={() => router.navigate('/plan')}
      />
      <List.Item
        title={t('settings.ai')}
        description={t('settings.ai.body')}
        left={(props) => <List.Icon {...props} icon="creation-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-ai"
        onPress={() => router.push('/settings/ai')}
      />
      <List.Item
        title={t('settings.backup')}
        description={t('settings.backup.body')}
        left={(props) => <List.Icon {...props} icon="shield-lock-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-backup"
        onPress={() => router.push('/settings/backup')}
      />
      <List.Item
        title={t('settings.beta')}
        description={t('settings.beta.body')}
        left={(props) => <List.Icon {...props} icon="message-draw" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-beta"
        onPress={() => router.push('/settings/beta')}
      />

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.language')}
        </Text>
        <SegmentedButtons
          value={language}
          onValueChange={(value) => {
            const parsed = languageSchema.safeParse(value);
            if (parsed.success) persist(settingsService.setLanguage(parsed.data));
          }}
          buttons={[
            { value: 'en', label: t('settings.language.en'), testID: 'settings-language-en' },
            { value: 'bn', label: t('settings.language.bn'), testID: 'settings-language-bn' },
          ]}
        />
      </View>

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.theme')}
        </Text>
        <SegmentedButtons
          value={themeMode}
          onValueChange={(value) => {
            const parsed = themeModeSchema.safeParse(value);
            if (parsed.success) persist(settingsService.setThemeMode(parsed.data));
          }}
          buttons={[
            { value: 'system', label: t('settings.theme.system') },
            { value: 'light', label: t('settings.theme.light') },
            { value: 'dark', label: t('settings.theme.dark') },
          ]}
        />
      </View>

      <OpeningBalanceSection />

      <CurrencySection onPersist={persist} />

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.weekStart')}
        </Text>
        <SegmentedButtons
          value={weekStart}
          onValueChange={(value) => {
            const parsed = weekStartSchema.safeParse(value);
            if (parsed.success) persist(settingsService.setWeekStart(parsed.data));
          }}
          buttons={weekStartSchema.options.map((option) => ({
            value: option,
            label: t(`settings.weekStart.${option}`),
            testID: `settings-week-start-${option}`,
          }))}
        />
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('settings.weekStart.body')}
        </Text>
      </View>

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.receipts')}
        </Text>
        <View style={styles.row}>
          <Text variant="bodyLarge" style={styles.flex} nativeID="delete-receipt-images-label">
            {t('settings.receipts.deleteImages')}
          </Text>
          <Switch
            value={deleteReceiptImages}
            accessibilityLabel={t('settings.receipts.deleteImages')}
            testID="settings-delete-receipt-images"
            onValueChange={(enabled) => persist(settingsService.setDeleteReceiptImagesAfterSave(enabled))}
          />
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('settings.receipts.deleteImages.body')}
        </Text>
      </View>

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.loop')}
        </Text>
        <View style={styles.row}>
          <Text variant="bodyLarge" style={styles.flex}>
            {t('settings.loop.business')}
          </Text>
          <Switch
            value={businessMode}
            accessibilityLabel={t('settings.loop.business')}
            testID="settings-business-mode"
            onValueChange={(enabled) => persist(settingsService.setBusinessMode(enabled))}
          />
        </View>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('settings.loop.business.body')}
        </Text>
        <View style={styles.row}>
          <Text variant="bodyLarge" style={styles.flex}>
            {t('settings.loop.worthIt')}
          </Text>
          <Switch
            value={worthItCard}
            accessibilityLabel={t('settings.loop.worthIt')}
            testID="settings-worth-it"
            onValueChange={(enabled) => persist(settingsService.setWorthItCard(enabled))}
          />
        </View>
        <Text variant="bodyLarge">{t('settings.loop.storyDay')}</Text>
        <View style={styles.days}>
          {[0, 1, 2, 3, 4, 5, 6].map((day) => (
            <SelectChip
              key={day}
              compact
              selected={storyDay === day}
              showSelectedCheck={false}
              style={styles.day}
              textStyle={styles.dayText}
              testID={`settings-story-day-${day}`}
              onPress={() => persist(settingsService.setStoryDay(day))}>
              {formatWeekdayShort(day, language)}
            </SelectChip>
          ))}
        </View>
      </View>

      <HelperText type="error" visible={saveFailed}>
        {t('settings.saveError')}
      </HelperText>

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.privacy')}
        </Text>
        <View style={styles.row}>
          <Icon
            source={encryption === 'verified' ? 'lock-check' : 'lock-alert'}
            size={20}
            color={encryption === 'verified' ? theme.colors.primary : theme.colors.error}
          />
          <Text variant="bodyMedium" style={styles.flex} testID={`settings-encryption-${encryption}`}>
            {t(encryption === 'verified' ? 'settings.encryption.verified' : 'settings.encryption.unverified')}
          </Text>
        </View>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('app.offlineNotice')}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="settings-schema-version">
          {t('settings.schemaVersion', { version: schemaVersion })}
        </Text>
      </View>

      <View style={styles.section}>
        <Text variant="titleMedium" accessibilityRole="header">
          {t('settings.reset.section')}
        </Text>
        <List.Item
          title={t('reset.title')}
          description={t('settings.reset.body')}
          titleStyle={{ color: theme.colors.error }}
          left={(props) => <List.Icon {...props} color={theme.colors.error} icon="delete-forever-outline" />}
          right={(props) => <List.Icon {...props} icon="chevron-right" />}
          style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
          testID="settings-reset"
          onPress={() => router.push('/settings/reset')}
        />
      </View>

      {__DEV__ ? <DeveloperTools /> : null}
    </KeyboardScrollView>
  );
}

const SAMPLE_COUNT = 150;
/** The SRS §3 Home budget is set for this many entries. */
const SPEED_COUNT = 20_000;

/** Development builds only: fills the ledger with made-up entries to try the list, paging and filters. */
function DeveloperTools() {
  const { t, language } = useTranslation();
  const { transactions, newId } = useTransactionServices();
  const { executor } = useDatabase();
  const weekStart = useSettingsStore((store) => store.weekStart);
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  const [bulk, setBulk] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  const [timing, setTiming] = useState<{ status: 'idle' | 'working' | 'failed' } | { status: 'done'; home: Timing; report: Timing }>({
    status: 'idle',
  });

  const addSpeedEntries = async () => {
    setBulk('working');
    try {
      const now = systemClock();
      await insertBulkTransactions(executor, makeSampleTransactions(SPEED_COUNT, toLocalDate(now), newId), toUtcTimestamp(now));
      setBulk('done');
    } catch {
      setBulk('failed');
    }
  };

  const timeScreens = async () => {
    setTiming({ status: 'working' });
    try {
      const result = await timeHomeAndReports(executor, resolveWeekStart(weekStart, getDeviceFirstWeekday()));
      setTiming({ status: 'done', ...result });
    } catch {
      setTiming({ status: 'failed' });
    }
  };

  const ms = (value: number) => formatCount(Math.round(value), language);

  const addSamples = async () => {
    setState('working');
    try {
      for (const entry of makeSampleEntries(SAMPLE_COUNT, toLocalDate(systemClock()), newId)) {
        await transactions.addManual(entry);
      }
      setState('done');
    } catch {
      setState('failed');
    }
  };

  return (
    <View style={styles.section}>
      <Text variant="titleMedium" accessibilityRole="header">
        {t('settings.dev.title')}
      </Text>
      <ActionButton
        kind="job"
        mode="outlined"
        icon="database-plus"
        label={t('settings.dev.sample', { n: formatCount(SAMPLE_COUNT, language) })}
        busyLabel={t('action.working')}
        status={state === 'working' ? 'busy' : 'idle'}
        testID="settings-dev-sample"
        onPress={() => void addSamples()}
      />
      {state === 'done' || state === 'failed' ? (
        <HelperText type={state === 'done' ? 'info' : 'error'} testID="settings-dev-sample-result">
          {t(state === 'done' ? 'settings.dev.sample.done' : 'settings.dev.sample.failed', {
            n: formatCount(SAMPLE_COUNT, language),
          })}
        </HelperText>
      ) : null}
      <ActionButton
        kind="job"
        mode="outlined"
        icon="database-arrow-up"
        label={t('settings.dev.bulk', { n: formatCount(SPEED_COUNT, language) })}
        busyLabel={t('action.working')}
        status={bulk === 'working' ? 'busy' : 'idle'}
        testID="settings-dev-bulk"
        onPress={() => void addSpeedEntries()}
      />
      {bulk === 'done' || bulk === 'failed' ? (
        <HelperText type={bulk === 'done' ? 'info' : 'error'} testID="settings-dev-bulk-result">
          {t(bulk === 'done' ? 'settings.dev.sample.done' : 'settings.dev.sample.failed', { n: formatCount(SPEED_COUNT, language) })}
        </HelperText>
      ) : null}
      <ActionButton
        kind="job"
        mode="outlined"
        icon="timer-outline"
        label={t('settings.dev.timing')}
        busyLabel={t('action.working')}
        status={timing.status === 'working' ? 'busy' : 'idle'}
        testID="settings-dev-timing"
        onPress={() => void timeScreens()}
      />
      {timing.status === 'done' ? (
        <HelperText type="info" testID="settings-dev-timing-result">
          {t('settings.dev.timing.result', {
            homeMedian: ms(timing.home.medianMs),
            homeP95: ms(timing.home.p95Ms),
            reportMedian: ms(timing.report.medianMs),
            reportP95: ms(timing.report.p95Ms),
          })}
        </HelperText>
      ) : timing.status === 'failed' ? (
        <HelperText type="error">{t('settings.dev.timing.failed')}</HelperText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
  },
  section: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  days: { flexDirection: 'row', gap: 4 },
  day: { flex: 1, minWidth: 0 },
  dayText: { flex: 1, marginHorizontal: 0, textAlign: 'center' },
  flex: {
    flex: 1,
  },
  link: {
    borderRadius: 16,
  },
});
