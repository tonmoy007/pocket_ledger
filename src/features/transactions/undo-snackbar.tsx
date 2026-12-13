import { useEffect, useRef } from 'react';

import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ReceiptLinkError } from '@/services/receipt-link-service';
import { UndoError } from '@/services/transaction-service';
import { useReceiptLinkService, useTransactionServices } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';
import { useUndoStore, type PendingUndo } from '@/stores/undo-store';

/** Long enough to notice and reach the button on a busy day; the change is already saved either way. */
const UNDO_DURATION_MS = 8000;
const RESULT_DURATION_MS = 2500;

function labelFor(pending: PendingUndo): TranslationKey {
  if (pending.kind === 'receipts') return `undo.receipts.${pending.receiptAction ?? 'attached'}`;
  return pending.kind === 'updated' ? 'undo.updated' : `undo.deleted.${pending.type}`;
}

/**
 * Offers to undo the last edit or delete (SRS §6.3) in the app's one toast (D-191). Mounted once,
 * so the offer follows the user from the detail screen back to the list. Undo writes first; the
 * message changes only after the database has the restored state, and then every screen that
 * listens with `useUndone` reloads.
 */
export function UndoToast() {
  const { t } = useTranslation();
  const pending = useUndoStore((state) => state.pending);
  const { transactions } = useTransactionServices();
  const links = useReceiptLinkService();
  const busy = useRef(false);
  const latest = useRef({ t, transactions, links });
  useEffect(() => {
    latest.current = { t, transactions, links };
  });

  useEffect(() => {
    if (pending === null) return;
    const toasts = useToastStore.getState();
    const say = (key: TranslationKey, tone: 'neutral' | 'error') =>
      toasts.show({ message: latest.current.t(key), tone, duration: RESULT_DURATION_MS, testID: 'undo-result' });

    const undo = async (offer: PendingUndo) => {
      if (busy.current) return;
      busy.current = true;
      useUndoStore.getState().clear(offer.undoId);
      try {
        if (offer.kind === 'receipts') {
          // Attach, link, remove and split are one group each (D-97).
          await latest.current.links.undo(offer.undoId);
        } else {
          await latest.current.transactions.undo(offer.undoId);
        }
        say('undo.done', 'neutral');
        useUndoStore.getState().markUndone();
      } catch (error) {
        if (error instanceof ReceiptLinkError) {
          say(error.code === 'CANNOT_UNDO' ? 'undo.error.NOT_LATEST' : 'undo.error.failed', 'error');
          return;
        }
        const code = error instanceof UndoError ? error.code : null;
        if (code === 'ALREADY_UNDONE') {
          // An earlier tap went through; reload so the screen shows it.
          say('undo.done', 'neutral');
          useUndoStore.getState().markUndone();
        } else {
          say(code === 'NOT_LATEST' ? 'undo.error.NOT_LATEST' : 'undo.error.failed', 'error');
        }
      } finally {
        busy.current = false;
      }
    };

    toasts.show({
      message: latest.current.t(labelFor(pending)),
      tone: 'neutral',
      duration: UNDO_DURATION_MS,
      testID: 'undo-snackbar',
      action: { label: latest.current.t('undo.action'), testID: 'undo-action', onPress: () => void undo(pending) },
    });
  }, [pending]);

  return null;
}

/** Runs `reload` after every saved undo, so a screen showing the entry is never stale. */
export function useUndone(reload: () => void): void {
  const undone = useUndoStore((state) => state.undone);
  const latest = useRef(reload);
  useEffect(() => {
    latest.current = reload;
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    latest.current();
  }, [undone]);
}
