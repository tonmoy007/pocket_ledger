import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Snackbar, Text, useTheme } from 'react-native-paper';

import { formatAmount } from '@/domain/money/money';
import { useTranslation } from '@/localization/i18n';
import { useReceiptLinkService, useTransactionServices } from '@/services/use-services';
import { useReceiptScanStore, type AttachedReceipt, type SavedReceipt } from '@/stores/receipt-scan-store';
import { useUndoStore } from '@/stores/undo-store';

const DURATION_MS = 8000;

/**
 * "Saved ৳2,340 · Undo" after a receipt is saved, on whichever screen the review closed onto.
 * Undo deletes the expense (soft delete, receipt included), which can itself be undone from the
 * usual undo snackbar, so nothing is ever lost by a stray tap.
 */
export function ReceiptSavedSnackbar({ bottomOffset = 0, onChanged }: { bottomOffset?: number; onChanged?: () => void }) {
  const { t, language } = useTranslation();
  const { transactions } = useTransactionServices();
  const offerUndo = useUndoStore((state) => state.offer);
  const router = useRouter();
  const theme = useTheme();
  const links = useReceiptLinkService();
  const [saved, setSaved] = useState<SavedReceipt | null>(null);
  const [attached, setAttached] = useState<AttachedReceipt | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      const store = useReceiptScanStore.getState();
      const next = store.consumeSaved();
      if (next) setSaved(next);
      // A scan attached from the "Already logged this?" card stays on this screen (D-94).
      const joined = store.consumeAttached();
      if (joined) setAttached(joined);
    }, []),
  );

  const undoAttach = async (entry: AttachedReceipt) => {
    setAttached(null);
    try {
      await links.undo(entry.undoGroupId);
      onChanged?.();
    } catch {
      setFailed(true);
    }
  };

  const undo = async (entry: SavedReceipt) => {
    setSaved(null);
    try {
      const { undoId } = await transactions.delete(entry.transactionId, entry.savedAt);
      offerUndo({ undoId, kind: 'deleted', type: 'expense', transactionId: entry.transactionId });
      onChanged?.();
    } catch {
      // Edited or deleted elsewhere in the meantime: say so rather than guess.
      setFailed(true);
    }
  };

  return (
    <>
      <Snackbar
        visible={saved !== null}
        duration={DURATION_MS}
        wrapperStyle={[styles.wrapper, { bottom: bottomOffset }]}
        testID="receipt-saved"
        action={saved ? { label: t('undo.action'), testID: 'receipt-saved-undo', onPress: () => void undo(saved) } : undefined}
        onDismiss={() => setSaved(null)}>
        {saved ? t('scan.saved', { amount: formatAmount(saved.totalMinor, language) }) : ''}
      </Snackbar>
      <Snackbar
        visible={attached !== null}
        duration={DURATION_MS}
        wrapperStyle={[styles.wrapper, { bottom: bottomOffset }]}
        testID="receipt-attached"
        action={attached ? { label: t('undo.action'), testID: 'receipt-attached-undo', onPress: () => void undoAttach(attached) } : undefined}
        onDismiss={() => setAttached(null)}>
        {attached ? (
          <View style={styles.attached}>
            <Text style={[styles.attachedText, { color: theme.colors.inverseOnSurface }]} numberOfLines={2}>
              {t('scan.attached', { title: attached.title })}
            </Text>
            <Button
              compact
              mode="text"
              textColor={theme.colors.inversePrimary}
              testID="receipt-attached-open"
              onPress={() => {
                setAttached(null);
                router.push({ pathname: '/transaction/[id]', params: { id: attached.transactionId } });
              }}>
              {t('scan.attached.open')}
            </Button>
          </View>
        ) : (
          ''
        )}
      </Snackbar>
      <Snackbar visible={failed} duration={3000} wrapperStyle={[styles.wrapper, { bottom: bottomOffset }]} onDismiss={() => setFailed(false)}>
        {t('undo.error.failed')}
      </Snackbar>
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
  },
  attached: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  attachedText: {
    flex: 1,
  },
});
