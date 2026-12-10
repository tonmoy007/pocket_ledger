import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, List, SegmentedButtons, Switch, Text, useTheme } from 'react-native-paper';

import { useDatabase } from '@/db/database-provider';
import { makeSampleEntries } from '@/dev/sample-entries';
import { toLocalDate } from '@/domain/date/local-date';
import { languageSchema, themeModeSchema, weekStartSchema } from '@/domain/settings/settings';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService, useTransactionServices } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';
import { systemClock } from '@/utils/clock';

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
  const [saveFailed, setSaveFailed] = useState(false);
  const router = useRouter();

  const persist = (task: Promise<void>) => {
    setSaveFailed(false);
    task.catch(() => setSaveFailed(true));
  };

  return (
    <ScrollView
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
        title={t('settings.backup')}
        description={t('settings.backup.body')}
        left={(props) => <List.Icon {...props} icon="shield-lock-outline" />}
        right={(props) => <List.Icon {...props} icon="chevron-right" />}
        style={[styles.link, { backgroundColor: theme.colors.elevation.level1 }]}
        testID="settings-backup"
        onPress={() => router.push('/settings/backup')}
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
            { value: 'en', label: t('settings.language.en') },
            { value: 'bn', label: t('settings.language.bn') },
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

      {__DEV__ ? <DeveloperTools /> : null}
    </ScrollView>
  );
}

const SAMPLE_COUNT = 150;

/** Development builds only: fills the ledger with made-up entries to try the list, paging and filters. */
function DeveloperTools() {
  const { t, language } = useTranslation();
  const { transactions, newId } = useTransactionServices();
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');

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
      <Button
        mode="outlined"
        icon="database-plus"
        loading={state === 'working'}
        disabled={state === 'working'}
        testID="settings-dev-sample"
        onPress={() => void addSamples()}>
        {t('settings.dev.sample', { n: formatCount(SAMPLE_COUNT, language) })}
      </Button>
      {state === 'done' || state === 'failed' ? (
        <HelperText type={state === 'done' ? 'info' : 'error'} testID="settings-dev-sample-result">
          {t(state === 'done' ? 'settings.dev.sample.done' : 'settings.dev.sample.failed', {
            n: formatCount(SAMPLE_COUNT, language),
          })}
        </HelperText>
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
  flex: {
    flex: 1,
  },
  link: {
    borderRadius: 16,
  },
});
