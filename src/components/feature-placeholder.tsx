import { StyleSheet, View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';

import { useTranslation, type TranslationKey } from '@/localization/i18n';

import { StateView } from './state-view';

interface FeaturePlaceholderProps {
  icon: string;
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
  noteKey?: TranslationKey;
  testID?: string;
}

/** Explicit "not built yet" state for tabs whose milestone has not started. */
export function FeaturePlaceholder({ icon, titleKey, bodyKey, noteKey, testID }: FeaturePlaceholderProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <View style={styles.flex}>
      <StateView
        icon={icon}
        testID={testID}
        title={t(titleKey)}
        body={t(bodyKey)}
        action={
          <View style={styles.notes}>
            {noteKey ? (
              <Text variant="bodySmall" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
                {t(noteKey)}
              </Text>
            ) : null}
            <Text variant="labelMedium" style={[styles.center, { color: theme.colors.secondary }]}>
              {t('app.underDevelopment')}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  notes: {
    gap: 8,
  },
  center: {
    textAlign: 'center',
  },
});
