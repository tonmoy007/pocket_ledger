import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, HelperText, Icon, Text, useTheme } from 'react-native-paper';

import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';

import { useScanFlow } from './use-scan-flow';

export function ScanHomeScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { ocrAvailable } = useReceiptServices();
  const flow = useScanFlow();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const max = formatCount(MAX_RECEIPT_PARTS, language);

  // After a receipt is saved the review closes onto this tab; show the saved expense in the list.
  useFocusEffect(
    useCallback(() => {
      if (useReceiptScanStore.getState().consumeSaved()) router.navigate('/transactions');
    }, [router]),
  );

  const pick = async () => {
    setPicking(true);
    setNotice(null);
    const result = await flow.pickFromGallery('tab');
    setPicking(false);
    if (result === 'error') setNotice('scan.gallery.error');
    if (result === 'trimmed') setNotice('scan.gallery.tooMany');
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      <View style={styles.intro}>
        <Text variant="headlineSmall" accessibilityRole="header" testID="scan-screen">
          {t('scan.title')}
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('scan.body')}
        </Text>
      </View>

      <View style={styles.actions}>
        <Button
          mode="contained"
          icon="line-scan"
          testID="scan-camera"
          contentStyle={styles.primaryAction}
          labelStyle={styles.primaryLabel}
          onPress={() => router.push('/receipt/capture')}>
          {t('scan.camera')}
        </Button>
        <Button
          mode="text"
          icon="image-multiple"
          testID="scan-gallery"
          loading={picking}
          disabled={picking}
          onPress={pick}>
          {t('scan.gallery')}
        </Button>
        {notice ? (
          <HelperText type="error" visible testID="scan-notice">
            {t(notice, { max })}
          </HelperText>
        ) : null}
      </View>

      {ocrAvailable ? (
        <Card mode="contained">
          <Card.Content style={styles.card}>
            <View style={styles.cardTitle}>
              <Icon source="gesture-swipe-down" size={22} color={theme.colors.primary} />
              <Text variant="titleMedium" accessibilityRole="header">
                {t('scan.how.title')}
              </Text>
            </View>
            {(['scan.how.step1', 'scan.how.step2', 'scan.how.step3'] as const).map((key, index) => (
              <View key={key} style={styles.step}>
                <View style={[styles.stepNumber, { backgroundColor: theme.colors.primary }]}>
                  <Text variant="labelLarge" style={{ color: theme.colors.onPrimary }}>
                    {formatCount(index + 1, language)}
                  </Text>
                </View>
                <Text variant="bodyMedium" style={styles.stepText}>
                  {t(key)}
                </Text>
              </View>
            ))}
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              <Text variant="titleSmall">{t('scan.long.title')} </Text>
              {t('scan.long.body')}
            </Text>
          </Card.Content>
        </Card>
      ) : null}

      <Card mode="outlined">
        <Card.Content style={styles.card}>
          <View style={styles.cardTitle}>
            <Icon source="lightbulb-on-outline" size={22} color={theme.colors.primary} />
            <Text variant="titleMedium">{t('scan.tips.title')}</Text>
          </View>
          <Text variant="bodyMedium">{t('scan.tips.body')}</Text>
        </Card.Content>
      </Card>

      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('scan.gallery.hint', { max })}
      </Text>
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('scan.bengaliLimitation')}
      </Text>
      {ocrAvailable ? null : (
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="scan-ocr-unavailable">
          {t('scan.unavailable')}
        </Text>
      )}
      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {t('app.offlineNotice')}
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
  },
  intro: {
    gap: 4,
  },
  actions: {
    gap: 8,
  },
  primaryAction: {
    minHeight: 64,
  },
  primaryLabel: {
    fontSize: 18,
    lineHeight: 24,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: {
    flex: 1,
    paddingTop: 3,
  },
  card: {
    gap: 8,
  },
  cardTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
