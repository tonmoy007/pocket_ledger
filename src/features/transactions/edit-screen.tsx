import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Button } from 'react-native-paper';

import { StateView } from '@/components/state-view';
import type { TransactionDetail } from '@/domain/transaction/transaction';
import { useTranslation } from '@/localization/i18n';
import { useLedgerService } from '@/services/use-services';

import { TransactionEntryScreen } from './entry-screen';

type EditState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'missing' }
  | { readonly status: 'ready'; readonly transaction: TransactionDetail };

/** Loads the saved transaction, then shows the entry form filled with it. */
export function TransactionEditScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const ledger = useLedgerService();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [state, setState] = useState<EditState>({ status: 'loading' });

  const load = useCallback(() => {
    let cancelled = false;
    ledger.getTransaction(id).then(
      (transaction) => {
        if (!cancelled) setState(transaction === null ? { status: 'missing' } : { status: 'ready', transaction });
      },
      () => {
        if (!cancelled) setState({ status: 'error' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [ledger, id]);

  useEffect(load, [load]);

  switch (state.status) {
    case 'loading':
      return <StateView loading title={t('edit.title')} />;
    case 'missing':
      return (
        <StateView
          icon="file-hidden"
          title={t('detail.notFound.title')}
          body={t('detail.notFound.body')}
          testID="edit-missing"
          action={
            <Button mode="contained" onPress={() => router.back()}>
              {t('detail.back')}
            </Button>
          }
        />
      );
    case 'error':
      return (
        <StateView
          tone="error"
          icon="alert-circle-outline"
          title={t('edit.loadError')}
          testID="edit-error"
          action={
            <Button
              mode="contained"
              onPress={() => {
                setState({ status: 'loading' });
                load();
              }}>
              {t('common.retry')}
            </Button>
          }
        />
      );
    case 'ready':
      return <TransactionEntryScreen editing={state.transaction} />;
    default: {
      const unknown: never = state;
      return unknown;
    }
  }
}
