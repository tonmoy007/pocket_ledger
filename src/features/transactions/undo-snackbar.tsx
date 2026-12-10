import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Snackbar } from 'react-native-paper';

import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ReceiptLinkError } from '@/services/receipt-link-service';
import { UndoError, type UndoResult } from '@/services/transaction-service';
import { useReceiptLinkService, useTransactionServices } from '@/services/use-services';
import { useUndoStore, type PendingUndo } from '@/stores/undo-store';

/** Long enough to notice and reach the button on a busy day; the change is already saved either way. */
const UNDO_DURATION_MS = 8000;
const RESULT_DURATION_MS = 2500;

function labelFor(pending: PendingUndo): TranslationKey {
  if (pending.kind === 'receipts') return `undo.receipts.${pending.receiptAction ?? 'attached'}`;
  return pending.kind === 'updated' ? 'undo.updated' : `undo.deleted.${pending.type}`;
}

interface UndoSnackbarProps {
  /** Called after an undo is saved, so the screen can reload. */
  readonly onUndone?: (result: UndoResult) => void;
  /** Lifts the snackbar above a floating button or a bottom bar. */
  readonly bottomOffset?: number;
}

/**
 * Offers to undo the last edit or delete (SRS §6.3). Shown by whichever screen is in front, so
 * it follows the user back from the detail screen to the list. Undo writes first; the message
 * changes only after the database has the restored state.
 */
export function UndoSnackbar({ onUndone, bottomOffset = 0 }: UndoSnackbarProps) {
  const { t } = useTranslation();
  const focused = useIsFocused();
  const pending = useUndoStore((state) => state.pending);
  const clear = useUndoStore((state) => state.clear);
  const { transactions } = useTransactionServices();
  const links = useReceiptLinkService();
  const [result, setResult] = useState<TranslationKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (result === null) return;
    const timer = setTimeout(() => setResult(null), RESULT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [result]);

  const undo = async (offer: PendingUndo) => {
    if (busy) return;
    setBusy(true);
    clear(offer.undoId);
    try {
      if (offer.kind === 'receipts') {
        // Attach, link, remove and split are one group each (D-97).
        await links.undo(offer.undoId);
        setResult('undo.done');
        onUndone?.({ transactionId: offer.transactionId, undone: 'update' });
        return;
      }
      const done = await transactions.undo(offer.undoId);
      setResult('undo.done');
      onUndone?.(done);
    } catch (error) {
      if (error instanceof ReceiptLinkError) {
        setResult(error.code === 'CANNOT_UNDO' ? 'undo.error.NOT_LATEST' : 'undo.error.failed');
        return;
      }
      const code = error instanceof UndoError ? error.code : null;
      if (code === 'ALREADY_UNDONE') {
        // An earlier tap went through; reload so the screen shows it.
        setResult('undo.done');
        onUndone?.({ transactionId: offer.transactionId, undone: offer.kind === 'updated' ? 'update' : 'delete' });
      } else {
        setResult(code === 'NOT_LATEST' ? 'undo.error.NOT_LATEST' : 'undo.error.failed');
      }
    } finally {
      setBusy(false);
    }
  };

  const wrapper = [styles.wrapper, { bottom: bottomOffset }];
  return (
    <>
      <Snackbar
        visible={focused && pending !== null && result === null}
        duration={UNDO_DURATION_MS}
        wrapperStyle={wrapper}
        testID="undo-snackbar"
        action={
          pending === null
            ? undefined
            : { label: t('undo.action'), testID: 'undo-action', onPress: () => void undo(pending) }
        }
        onDismiss={() => {
          if (pending !== null) clear(pending.undoId);
        }}>
        {pending === null ? '' : t(labelFor(pending))}
      </Snackbar>
      <Snackbar
        visible={focused && result !== null}
        duration={RESULT_DURATION_MS}
        wrapperStyle={wrapper}
        testID="undo-result"
        onDismiss={() => setResult(null)}>
        {result === null ? '' : t(result)}
      </Snackbar>
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
  },
});
