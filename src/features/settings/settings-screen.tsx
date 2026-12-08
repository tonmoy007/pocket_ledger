import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { HelperText, Icon, SegmentedButtons, Switch, Text, useTheme } from 'react-native-paper';

import { useDatabase } from '@/db/database-provider';
import { languageSchema, themeModeSchema } from '@/domain/settings/settings';
import { useTranslation } from '@/localization/i18n';
import { useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

export function SettingsScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const settingsService = useSettingsService();
  const { encryption, schemaVersion } = useDatabase();
  const language = useSettingsStore((state) => state.language);
  const themeMode = useSettingsStore((state) => state.themeMode);
  const deleteReceiptImages = useSettingsStore((state) => state.deleteReceiptImagesAfterSave);
  const [saveFailed, setSaveFailed] = useState(false);

  const persist = (task: Promise<void>) => {
    setSaveFailed(false);
    task.catch(() => setSaveFailed(true));
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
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
    </ScrollView>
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
});
