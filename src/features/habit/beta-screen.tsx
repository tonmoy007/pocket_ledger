import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, Text, TextInput, useTheme } from 'react-native-paper';

import { BETA_NOTES_MAX, buildBetaReport, type BetaFacts } from '@/domain/beta/report';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useHabitService } from '@/services/use-services';

const TRY: readonly TranslationKey[] = ['beta.try.entry', 'beta.try.pocket', 'beta.try.today', 'beta.try.split', 'beta.try.bills', 'beta.try.backup'];

/**
 * Beta feedback that stays offline (docs/beta/README.md): the tester reads the exact text first and
 * picks where to share it. The app opens the phone's share sheet and sends nothing on its own.
 */
export function BetaScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const service = useHabitService();
  const [facts, setFacts] = useState<BetaFacts | null>(null);
  const [notes, setNotes] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    service.betaUsage().then(
      ({ counts, schemaVersion, share }) =>
        setFacts({
          appVersion: Constants.expoConfig?.version ?? '?',
          schemaVersion,
          platform: Platform.OS,
          osVersion: String(Platform.Version),
          language,
          entries: counts.entries,
          checks: counts.checks,
          splits: counts.splits,
          billsPaid: counts.billsPaid,
          share,
        }),
      () => setFailed(true),
    );
  }, [service, language]);

  const report =
    facts === null
      ? ''
      : buildBetaReport(
          facts,
          {
            title: t('beta.report.title'),
            app: t('beta.report.app'),
            phone: t('beta.report.phone'),
            window: t('beta.report.window'),
            entries: t('beta.report.entries'),
            checks: t('beta.report.checks'),
            splits: t('beta.report.splits'),
            billsPaid: t('beta.report.billsPaid'),
            share: t('beta.report.share'),
            shareValue: t(`beta.share.${facts.share}`),
            notes: t('beta.report.notes'),
          },
          notes,
        );

  return (
    <ScrollView style={{ backgroundColor: theme.colors.background }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID="beta-screen">
      <Text variant="bodyMedium">{t('beta.intro')}</Text>
      <Card mode="contained">
        <Card.Content style={styles.card}>
          <Text variant="titleSmall" accessibilityRole="header">
            {t('beta.try.title')}
          </Text>
          {TRY.map((key) => (
            <View key={key} style={styles.row}>
              <Icon source="checkbox-blank-circle-outline" size={16} color={theme.colors.primary} />
              <Text variant="bodyMedium" style={styles.flex}>
                {t(key)}
              </Text>
            </View>
          ))}
        </Card.Content>
      </Card>
      <TextInput
        mode="outlined"
        multiline
        numberOfLines={5}
        label={t('beta.notes')}
        placeholder={t('beta.notes.placeholder')}
        value={notes}
        maxLength={BETA_NOTES_MAX}
        testID="beta-notes"
        onChangeText={setNotes}
      />
      <Card mode="outlined">
        <Card.Content style={styles.card}>
          <Text variant="titleSmall">{t('beta.preview')}</Text>
          <Text variant="bodySmall" selectable style={styles.mono} testID="beta-preview">
            {report}
          </Text>
        </Card.Content>
      </Card>
      {failed ? <HelperText type="error">{t('beta.loadError')}</HelperText> : null}
      <Button
        mode="contained"
        icon="share-variant-outline"
        disabled={facts === null}
        testID="beta-share"
        onPress={() => {
          Share.share({ message: report }).catch(() => undefined);
        }}>
        {t('beta.share')}
      </Button>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('beta.privacy')}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 14,
    paddingBottom: 40,
  },
  card: {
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
  mono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
