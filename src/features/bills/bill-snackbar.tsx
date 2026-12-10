import { useIsFocused } from 'expo-router';
import { StyleSheet } from 'react-native';
import { Snackbar } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';

import type { BillActions } from './use-bill-actions';

/** Long enough to notice and reach Undo on a busy day; the change is saved either way. */
const UNDO_MS = 8000;
const PLAIN_MS = 3000;

export function BillSnackbar({ actions, bottomOffset = 0 }: { actions: BillActions; bottomOffset?: number }) {
  const { t } = useTranslation();
  const focused = useIsFocused();
  const { notice } = actions;
  return (
    <Snackbar
      key={notice?.key ?? 0}
      visible={focused && notice !== null}
      duration={notice?.undoGroupId ? UNDO_MS : PLAIN_MS}
      wrapperStyle={[styles.wrapper, { bottom: bottomOffset }]}
      testID="bills-snackbar"
      action={notice?.undoGroupId ? { label: t('undo.action'), testID: 'bills-undo', onPress: () => void actions.undo() } : undefined}
      onDismiss={actions.clearNotice}>
      {notice?.message ?? ''}
    </Snackbar>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
  },
});
