import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, List, Text, useTheme } from 'react-native-paper';

import { UndoSnackbar } from '@/features/transactions/undo-snackbar';
import { MAX_RECEIPT_PARTS } from '@/domain/receipt/receipt-input';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useReceiptServices } from '@/services/use-services';
import { useReceiptScanStore } from '@/stores/receipt-scan-store';

import { ReceiptSavedSnackbar } from './saved-snackbar';
import { useScanFlow } from './use-scan-flow';

/**
 * The Scan tab: one big button that opens the camera already scanning, photos as the other way
 * in, and the instructions folded away for whoever wants them. After a save it offers Undo and
 * stays here, so the next receipt is one tap away.
 */
export function ScanHomeScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const { ocrAvailable } = useReceiptServices();
  const flow = useScanFlow();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<TranslationKey | null>(null);
  const max = formatCount(MAX_RECEIPT_PARTS, language);

  const pick = async () => {
    setPicking(true);
    setNotice(null);
    // From the Scan tab a scan is a new expense unless the user picks an entry on review.
    useReceiptScanStore.getState().setTarget(null);
    const result = await flow.pickFromGallery('tab');
    setPicking(false);
    if (result === 'error') setNotice('scan.gallery.error');
    if (result === 'trimmed') setNotice('scan.gallery.tooMany');
  };

  const muted = { color: theme.colors.onSurfaceVariant };

  return (
    <View style={styles.screen}>
      <ScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic">
        <View style={styles.intro}>
          <Text variant="headlineSmall" accessibilityRole="header" testID="scan-screen">
            {t('scan.title')}
          </Text>
          <Text variant="bodyMedium" style={muted}>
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
            onPress={() => {
              useReceiptScanStore.getState().setTarget(null);
              router.push('/receipt/capture');
            }}>
            {t('scan.camera')}
          </Button>
          <Button mode="text" icon="image-multiple" testID="scan-gallery" loading={picking} disabled={picking} onPress={pick}>
            {t('scan.gallery')}
          </Button>
          {notice ? (
            <HelperText type="error" visible testID="scan-notice">
              {t(notice, { max })}
            </HelperText>
          ) : null}
        </View>

        <List.Section style={styles.section}>
          {ocrAvailable ? (
            <List.Accordion
              title={t('scan.how.title')}
              left={(props) => <List.Icon {...props} icon="gesture-swipe-down" />}
              testID="scan-how">
              <View style={styles.folded}>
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
                <Text variant="bodyMedium" style={muted}>
                  <Text variant="titleSmall">{t('scan.long.title')} </Text>
                  {t('scan.long.body')}
                </Text>
              </View>
            </List.Accordion>
          ) : null}
          <List.Accordion title={t('scan.tips.title')} left={(props) => <List.Icon {...props} icon="lightbulb-on-outline" />}>
            <View style={styles.folded}>
              <Text variant="bodyMedium">{t('scan.tips.body')}</Text>
              <Text variant="bodySmall" style={muted}>
                {t('scan.gallery.hint', { max })}
              </Text>
            </View>
          </List.Accordion>
        </List.Section>

        <View style={styles.smallPrint}>
          <Icon source="translate" size={16} color={theme.colors.onSurfaceVariant} />
          <Text variant="bodySmall" style={[muted, styles.flex]}>
            {t('scan.bengaliLimitation')}
          </Text>
        </View>
        {ocrAvailable ? null : (
          <Text variant="bodySmall" style={muted} testID="scan-ocr-unavailable">
            {t('scan.unavailable')}
          </Text>
        )}
        <Text variant="bodySmall" style={muted}>
          {t('app.offlineNotice')}
        </Text>
      </ScrollView>
      <ReceiptSavedSnackbar />
      <UndoSnackbar />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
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
    minHeight: 72,
  },
  primaryLabel: {
    fontSize: 18,
    lineHeight: 24,
  },
  section: {
    marginVertical: 0,
  },
  folded: {
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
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
  smallPrint: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
  },
});
