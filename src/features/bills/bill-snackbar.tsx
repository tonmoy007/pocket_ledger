import { useIsFocused } from 'expo-router';

import { useStateToast } from '@/components/use-state-toast';
import { useTranslation } from '@/localization/i18n';

import type { BillActions } from './use-bill-actions';

/** Long enough to notice and reach Undo on a busy day; the change is saved either way. */
const UNDO_MS = 8000;
const PLAIN_MS = 3000;

/** "Rent marked paid · Undo" in the app's one toast (D-191), while this screen is in front. */
export function BillSnackbar({ actions }: { actions: BillActions }) {
  const { t } = useTranslation();
  const focused = useIsFocused();
  const { notice } = actions;
  useStateToast(
    focused && notice !== null
      ? {
          key: notice.key,
          message: notice.message,
          tone: 'neutral',
          duration: notice.undoGroupId ? UNDO_MS : PLAIN_MS,
          testID: 'bills-snackbar',
          action: notice.undoGroupId ? { label: t('undo.action'), testID: 'bills-undo', onPress: () => void actions.undo() } : undefined,
        }
      : null,
    actions.clearNotice,
  );
  return null;
}
