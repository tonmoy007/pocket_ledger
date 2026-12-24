import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

import { useStateToast } from '@/components/use-state-toast';
import { formatAmount } from '@/domain/money/money';
import { useTranslation } from '@/localization/i18n';
import { useReceiptLinkService, useTransactionServices } from '@/services/use-services';
import { useReceiptScanStore, type AttachedReceipt, type SavedReceipt } from '@/stores/receipt-scan-store';
import { useUndoStore } from '@/stores/undo-store';

const DURATION_MS = 8000;

type Shown = { readonly kind: 'saved'; readonly entry: SavedReceipt } | { readonly kind: 'attached'; readonly entry: AttachedReceipt } | { readonly kind: 'failed' };

/**
 * "Saved ৳2,340 · Undo" after a receipt is saved, on whichever screen the review closed onto, in
 * the app's one toast (D-191). Undo deletes the expense (soft delete, receipt included), which can
 * itself be undone from the usual undo toast, so nothing is ever lost by a stray tap.
 */
export function ReceiptSavedSnackbar({ onChanged }: { onChanged?: () => void }) {
  const { t, moneyFormat } = useTranslation();
  const { transactions } = useTransactionServices();
  const offerUndo = useUndoStore((state) => state.offer);
  const router = useRouter();
  const links = useReceiptLinkService();
  const [shown, setShown] = useState<{ readonly seq: number; readonly what: Shown } | null>(null);
  const show = (what: Shown) => setShown((current) => ({ seq: (current?.seq ?? 0) + 1, what }));

  useFocusEffect(
    useCallback(() => {
      const store = useReceiptScanStore.getState();
      const next = store.consumeSaved();
      if (next) setShown((current) => ({ seq: (current?.seq ?? 0) + 1, what: { kind: 'saved', entry: next } }));
      // A scan attached from the "Already logged this?" card stays on this screen (D-94).
      const joined = store.consumeAttached();
      if (joined) setShown((current) => ({ seq: (current?.seq ?? 0) + 1, what: { kind: 'attached', entry: joined } }));
    }, []),
  );

  const undoAttach = async (entry: AttachedReceipt) => {
    try {
      await links.undo(entry.undoGroupId);
      onChanged?.();
    } catch {
      show({ kind: 'failed' });
    }
  };

  const undo = async (entry: SavedReceipt) => {
    try {
      const { undoId } = await transactions.delete(entry.transactionId, entry.savedAt);
      offerUndo({ undoId, kind: 'deleted', type: 'expense', transactionId: entry.transactionId });
      onChanged?.();
    } catch {
      // Edited or deleted elsewhere in the meantime: say so rather than guess.
      show({ kind: 'failed' });
    }
  };

  const what = shown?.what ?? null;
  useStateToast(
    shown === null || what === null
      ? null
      : what.kind === 'saved'
        ? {
            key: shown.seq,
            message: t('scan.saved', { amount: formatAmount(what.entry.totalMinor, moneyFormat) }),
            tone: 'expense',
            duration: DURATION_MS,
            testID: 'receipt-saved',
            ...(what.entry.matchReceiptId === null
              ? {}
              : {
                  link: {
                    label: t('shopping.match.link'),
                    testID: 'receipt-saved-items',
                    onPress: () => router.push({ pathname: '/shopping/match', params: { receiptId: what.entry.matchReceiptId ?? '' } }),
                  },
                }),
            action: { label: t('undo.action'), testID: 'receipt-saved-undo', onPress: () => void undo(what.entry) },
          }
        : what.kind === 'attached'
          ? {
              key: shown.seq,
              message: t('scan.attached', { title: what.entry.title }),
              tone: 'neutral',
              duration: DURATION_MS,
              testID: 'receipt-attached',
              link: {
                label: t('scan.attached.open'),
                testID: 'receipt-attached-open',
                onPress: () => router.push({ pathname: '/transaction/[id]', params: { id: what.entry.transactionId } }),
              },
              action: { label: t('undo.action'), testID: 'receipt-attached-undo', onPress: () => void undoAttach(what.entry) },
            }
          : { key: shown.seq, message: t('undo.error.failed'), tone: 'error', duration: 3000 },
    () => setShown(null),
  );
  return null;
}
