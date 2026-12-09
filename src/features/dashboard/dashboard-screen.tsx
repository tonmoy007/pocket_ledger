import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';

/**
 * M0 shell. Summary cards and recent transactions are wired to the ledger in M1;
 * until then the screen shows an honest empty state instead of placeholder figures.
 */
export function DashboardScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      <View style={styles.offline}>
        <Icon source="shield-lock-outline" size={18} color={theme.colors.primary} />
        <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('app.offlineNotice')}
        </Text>
      </View>

      <Text variant="titleMedium" accessibilityRole="header" testID="home-quick-actions">
        {t('home.quickActions')}
      </Text>
      <View style={styles.actions}>
        <Button mode="contained" icon="plus" style={styles.action} testID="home-add" onPress={() => router.push('/transaction/new')}>
          {t('home.action.add')}
        </Button>
        <Button mode="contained-tonal" icon="microphone" style={styles.action} onPress={() => router.navigate('/voice')}>
          {t('home.action.voice')}
        </Button>
        <Button mode="contained-tonal" icon="line-scan" style={styles.action} onPress={() => router.navigate('/scan')}>
          {t('home.action.scan')}
        </Button>
      </View>

      <Card mode="contained">
        <Card.Content style={styles.empty}>
          <Icon source="wallet-outline" size={40} color={theme.colors.primary} />
          <Text variant="titleMedium">{t('home.empty.title')}</Text>
          <Text variant="bodyMedium" style={[styles.center, { color: theme.colors.onSurfaceVariant }]}>
            {t('home.empty.body')}
          </Text>
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
  },
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  action: {
    flexGrow: 1,
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 24,
  },
  center: {
    textAlign: 'center',
  },
});
