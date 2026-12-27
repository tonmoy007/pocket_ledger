import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, Portal, Text, useTheme } from 'react-native-paper';

import { SelectChip } from '@/components/select-chip';
import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import { groupLabel } from '@/features/categories/group-label';
import { useTranslation } from '@/localization/i18n';

import { categoryLabel } from './category-label';

/** Picks the category of one receipt line, grouped by parent group. Open while `title` is set. */
export function CategoryPickDialog({
  title,
  selected,
  categories,
  groups,
  groupOf,
  testID,
  onPick,
  onDismiss,
}: {
  title: string | null;
  selected: string | null;
  categories: readonly Category[];
  groups: readonly CategoryGroup[];
  groupOf: ReadonlyMap<string, string>;
  testID: string;
  onPick: (categoryId: string) => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <Portal>
      <Dialog visible={title !== null} onDismiss={onDismiss} testID={`${testID}er`}>
        <Dialog.Title numberOfLines={2}>{title ?? ''}</Dialog.Title>
        <Dialog.ScrollArea style={styles.area}>
          <ScrollView>
            {groups.map((group) => {
              const inGroup = categories.filter((category) => (groupOf.get(category.id) ?? 'grp_other') === group.id);
              if (inGroup.length === 0) return null;
              return (
                <View key={group.id} style={styles.group}>
                  <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                    {groupLabel(group, t)}
                  </Text>
                  <View style={styles.wrap}>
                    {inGroup.map((category) => {
                      const current = selected === category.id;
                      return (
                        <SelectChip
                          key={category.id}
                          icon={current ? 'check' : category.icon}
                          selected={current}
                          mode={current ? 'flat' : 'outlined'}
                          accessibilityState={{ selected: current }}
                          testID={`${testID}-${category.id}`}
                          onPress={() => onPick(category.id)}>
                          {categoryLabel(category, t, category.name)}
                        </SelectChip>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </ScrollView>
        </Dialog.ScrollArea>
        <Dialog.Actions>
          <Button onPress={onDismiss}>{t('common.cancel')}</Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  area: { maxHeight: 420, paddingHorizontal: 16 },
  group: { gap: 6, paddingVertical: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
});
