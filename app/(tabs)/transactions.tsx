import { StateView } from '@/components/state-view';
import { useTranslation } from '@/localization/i18n';

export default function TransactionsTab() {
  const { t } = useTranslation();
  return (
    <StateView icon="format-list-bulleted" title={t('transactions.empty.title')} body={t('transactions.empty.body')} />
  );
}
