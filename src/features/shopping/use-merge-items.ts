import { itemDisplayName } from '@/domain/shopping/item-list';
import { useTranslation } from '@/localization/i18n';
import type { ItemView } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { useShoppingStore } from '@/stores/shopping-store';
import { useToastStore } from '@/stores/toast-store';

/** Merges `other` into `keep`, then offers Undo wherever the user is by then. */
export function useMergeItems(): (keep: ItemView, other: ItemView) => void {
  const { t, language } = useTranslation();
  const service = useShoppingService();
  const changed = useShoppingStore((state) => state.changed);
  const failed = () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' });
  return (keep, other) => {
    service.merge(keep.id, other.id).then(({ undoGroupId }) => {
      changed();
      useToastStore.getState().show({
        message: t('shopping.merged', { other: itemDisplayName(other, language), name: itemDisplayName(keep, language) }),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: { label: t('common.undo'), testID: 'shopping-undo', onPress: () => void service.undo(undoGroupId).then(changed, failed) },
      });
    }, failed);
  };
}
