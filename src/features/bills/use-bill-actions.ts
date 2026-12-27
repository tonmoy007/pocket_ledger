import { useCallback, useRef, useState } from 'react';

import { formatAmount } from '@/domain/money/money';
import { confirm, tick } from '@/features/receipt/feedback';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { RecurringError, type DueBill } from '@/services/recurring-service';
import { useRecurringService, useWorkflowRunner } from '@/services/use-services';

import { billText } from './bill-text';

export interface BillNotice {
  readonly message: string;
  /** Set while the action can still be undone. */
  readonly undoGroupId: string | null;
  /** Bumped for every notice so the snackbar restarts its timer. */
  readonly key: number;
}

export interface BillActions {
  /** The occurrence being written, so its buttons show a spinner and other taps wait. */
  readonly busyId: string | null;
  readonly notice: BillNotice | null;
  /** `moneyPlaceId` left out: the wallet that paid it last time (D-263). */
  paid(due: DueBill, amountMinor?: number, moneyPlaceId?: string | null): Promise<void>;
  link(due: DueBill): Promise<void>;
  skip(due: DueBill): Promise<void>;
  undo(): Promise<void>;
  clearNotice(): void;
}

/**
 * Paid, link and skip for a bill card (SRS §23.5.15). Every action is saved before the screen
 * changes, and offers an 8-second Undo. `onChanged` reloads the screen afterwards.
 */
export function useBillActions(onChanged: () => void): BillActions {
  const { t, moneyFormat } = useTranslation();
  const service = useRecurringService();
  const workflows = useWorkflowRunner();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<BillNotice | null>(null);
  const counter = useRef(0);
  const busy = useRef(false);

  const show = useCallback((message: string, undoGroupId: string | null) => {
    counter.current += 1;
    setNotice({ message, undoGroupId, key: counter.current });
  }, []);

  const run = useCallback(
    async (id: string, action: () => Promise<{ message: string; undoGroupId: string | null }>) => {
      if (busy.current) return;
      busy.current = true;
      setBusyId(id);
      try {
        const result = await action();
        confirm();
        show(result.message, result.undoGroupId);
      } catch (error) {
        const code = error instanceof RecurringError ? error.code : null;
        const key: TranslationKey =
          code === 'NOT_OPEN' || code === 'NOT_LINKABLE' || code === 'CANNOT_UNDO' ? `bills.error.${code}` : 'bills.error.failed';
        show(t(key), null);
      } finally {
        busy.current = false;
        setBusyId(null);
        onChanged();
      }
    },
    [onChanged, show, t],
  );

  return {
    busyId,
    notice,
    paid: (due, amountMinor, moneyPlaceId) =>
      run(due.occurrenceId, async () => {
        const result = await service.markPaid({ occurrenceId: due.occurrenceId, transactionId: due.payTransactionId, amountMinor, moneyPlaceId });
        // The same step a typed income starts: the offer to split it into pots (D-134).
        if (due.bill.type === 'income' && result.status === 'paid') {
          workflows
            .runAll('salary_day', 'income_logged', [async () => ({ entry: result.transactionId }), async () => undefined])
            .catch(() => undefined);
        }
        const amount = formatAmount(amountMinor ?? due.usual.amountMinor, moneyFormat, { alwaysShowFraction: false });
        const done = t(billText(due.bill.type).donePaid, { name: due.bill.name, amount });
        const wallet = result.moneyPlaceName;
        return { message: wallet === null ? done : `${done} ${t(due.bill.type === 'expense' ? 'wallet.done.from' : 'wallet.done.in', { wallet })}`, undoGroupId: result.undoGroupId };
      }),
    link: (due) =>
      run(due.occurrenceId, async () => {
        if (due.likelyPayment === null) throw new RecurringError('NOT_LINKABLE');
        const result = await service.linkPayment(due.occurrenceId, due.likelyPayment.transactionId);
        return { message: t(billText(due.bill.type).doneLinked, { name: due.bill.name }), undoGroupId: result.undoGroupId };
      }),
    skip: (due) =>
      run(due.occurrenceId, async () => {
        const result = await service.skip(due.occurrenceId);
        tick();
        return { message: t('bills.done.skipped', { name: due.bill.name }), undoGroupId: result.undoGroupId };
      }),
    undo: async () => {
      const groupId = notice?.undoGroupId ?? null;
      if (groupId === null) return;
      setNotice(null);
      await run('undo', async () => {
        await service.undo(groupId);
        return { message: t('bills.done.undone'), undoGroupId: null };
      });
    },
    clearNotice: () => setNotice(null),
  };
}
