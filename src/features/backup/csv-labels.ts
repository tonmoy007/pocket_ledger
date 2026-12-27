import type { CsvLabels } from '@/domain/export/transactions-csv';
import type { useTranslation } from '@/localization/i18n';

type T = ReturnType<typeof useTranslation>['t'];

/** CSV headers and labels in the app's language (D-73). Shared by Settings and Reports. */
export function csvLabels(t: T): CsvLabels {
  return {
    headers: {
      date: t('backup.csv.header.date'),
      type: t('backup.csv.header.type'),
      amount: t('backup.csv.header.amount'),
      currency: t('backup.csv.header.currency'),
      category: t('backup.csv.header.category'),
      merchant: t('backup.csv.header.merchant'),
      description: t('backup.csv.header.description'),
      notes: t('backup.csv.header.notes'),
      source: t('backup.csv.header.source'),
      receipts: t('backup.csv.header.receipts'),
      id: t('backup.csv.header.id'),
      wallet: t('backup.csv.header.wallet'),
      categoryAmounts: t('backup.csv.header.categoryAmounts'),
    },
    types: { income: t('backup.csv.type.income'), expense: t('backup.csv.type.expense') },
    sources: {
      manual: t('backup.csv.source.manual'),
      voice: t('backup.csv.source.voice'),
      receipt: t('backup.csv.source.receipt'),
      recurring: t('backup.csv.source.recurring'),
      reconcile: t('backup.csv.source.reconcile'),
      paste: t('backup.csv.source.paste'),
    },
  };
}
