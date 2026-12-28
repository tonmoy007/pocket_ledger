import { useFocusEffect, useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, HelperText, IconButton, Portal, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { FormDialog } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import type { ManagedCategory } from '@/domain/category/category';
import { GROUP_NAME_MAX, MAX_GROUPS, type CategoryGroup } from '@/domain/category/groups';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { GroupError, type GroupWithCategories } from '@/services/group-service';
import { useGroupService } from '@/services/use-services';

import { CategoryBadge } from './category-badge';
import { groupLabel } from './group-label';

const LAYOUT = LinearTransition.duration(180).reduceMotion(ReduceMotion.System);

type NameDialog = { readonly mode: 'add' } | { readonly mode: 'rename'; readonly group: CategoryGroup };

/**
 * Categories in their parent groups (D-103): rename, reorder and add groups (up to twelve), and
 * move a category to another group. Groups only arrange; no entry or amount changes.
 */
export function GroupsPanel({ bottomInset }: { bottomInset: number }) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const router = useRouter();
  const service = useGroupService();
  const [groups, setGroups] = useState<readonly GroupWithCategories[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [naming, setNaming] = useState<NameDialog | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<TranslationKey | null>(null);
  const [moving, setMoving] = useState<ManagedCategory | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);

  const load = useCallback(() => {
    service.listWithCategories().then(
      (loaded) => {
        setGroups(loaded);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [service]);
  useFocusEffect(load);

  const run = async (task: () => Promise<unknown>): Promise<TranslationKey | null> => {
    setBusy(true);
    setError(null);
    try {
      await task();
      return null;
    } catch (caught) {
      return caught instanceof GroupError ? (`groups.error.${caught.code}` as TranslationKey) : 'groups.error.INVALID_INPUT';
    } finally {
      setBusy(false);
      load();
    }
  };

  if (failed) {
    return (
      <StateView
        title={t('manage.loadError')}
        icon="alert-circle-outline"
        tone="error"
        action={
          <Button mode="contained" onPress={load}>
            {t('manage.retry')}
          </Button>
        }
      />
    );
  }
  if (groups === null) return <StateView title={t('groups.title')} loading />;

  const move = (index: number, by: -1 | 1) => {
    const ids = groups.map((entry) => entry.group.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(index + by, 0, moved);
    void run(() => service.reorder(ids)).then(setError);
  };

  const submitName = async () => {
    if (naming === null) return;
    const failure =
      naming.mode === 'add'
        ? await run(() => service.add({ id: randomUUID(), name }))
        : await run(() => service.rename({ id: naming.group.id, name, expectedUpdatedAt: naming.group.updatedAt }));
    if (failure === null) setNaming(null);
    else setNameError(failure);
  };

  return (
    <View style={[styles.list, { paddingBottom: bottomInset }]} testID="groups-panel">
      {error ? <HelperText type="error">{t(error)}</HelperText> : null}
      {groups.map(({ group, categories }, index) => (
        <MotionView key={group.id} layout={LAYOUT}>
          <Surface mode="flat" elevation={1} style={styles.group} testID={`group-${group.id}`}>
            <View style={styles.header}>
              <View style={styles.flex}>
                <Text variant="titleSmall">{groupLabel(group, t)}</Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {t('groups.count', { n: formatCount(categories.length, language) })}
                </Text>
              </View>
              <IconButton hitSlop={8} icon="pencil-outline" accessibilityLabel={t('groups.rename')} testID={`group-rename-${group.id}`} onPress={() => {
                setName(groupLabel(group, t));
                setNameError(null);
                setNaming({ mode: 'rename', group });
              }} />
              <IconButton hitSlop={8} icon="chevron-up" disabled={index === 0 || busy} accessibilityLabel={t('groups.up')} testID={`group-up-${group.id}`} onPress={() => move(index, -1)} />
              <IconButton
                hitSlop={8}
                icon="chevron-down"
                disabled={index === groups.length - 1 || busy}
                accessibilityLabel={t('groups.down')}
                testID={`group-down-${group.id}`}
                onPress={() => move(index, 1)}
              />
            </View>
            <View style={styles.wrap}>
              {categories.map((category) => (
                <Chip
                  key={category.id}
                  avatar={<CategoryBadge icon={category.icon} color={category.color} size={24} />}
                  style={category.hidden ? styles.dim : undefined}
                  accessibilityHint={t('groups.move')}
                  testID={`group-category-${category.id}`}
                  onPress={() => setMoving(category)}>
                  {categoryLabel(category, t, category.name)}
                </Chip>
              ))}
            </View>
          </Surface>
        </MotionView>
      ))}
      <Button
        mode="outlined"
        icon="folder-plus-outline"
        disabled={groups.length >= MAX_GROUPS || busy}
        testID="groups-add"
        onPress={() => {
          setName('');
          setNameError(null);
          setNaming({ mode: 'add' });
        }}>
        {t('groups.add')}
      </Button>
      {groups.length >= MAX_GROUPS ? <HelperText type="info">{t('groups.error.TOO_MANY')}</HelperText> : null}
      <Button mode="text" icon="tag-text-outline" testID="groups-learned" onPress={() => router.push('/settings/learned')}>
        {t('settings.learned')}
      </Button>
      <Button mode="text" icon="basket-outline" testID="groups-items" onPress={() => router.push('/shopping/items')}>
        {t('shopping.items.title')}
      </Button>

      <Portal>
        <FormDialog visible={naming !== null} onDismiss={() => setNaming(null)} testID="group-name-dialog">
          <Dialog.Title>{t(naming?.mode === 'add' ? 'groups.add' : 'groups.rename')}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              label={t('groups.name')}
              value={name}
              maxLength={GROUP_NAME_MAX}
              autoFocus
              testID="group-name-input"
              onChangeText={(value) => {
                setName(value);
                setNameError(null);
              }}
            />
            {nameError ? <HelperText type="error">{t(nameError)}</HelperText> : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setNaming(null)}>{t('common.cancel')}</Button>
            <Button disabled={busy || name.trim().length === 0} testID="group-name-save" onPress={() => void submitName()}>
              {t('common.save')}
            </Button>
          </Dialog.Actions>
        </FormDialog>

        <Dialog visible={moving !== null} onDismiss={() => setMoving(null)} testID="group-move-dialog">
          <Dialog.Title>{moving ? categoryLabel(moving, t, moving.name) : ''}</Dialog.Title>
          <Dialog.Content style={styles.wrap}>
            {groups.map(({ group, categories }) => {
              const selected = moving !== null && categories.some((category) => category.id === moving.id);
              return (
                <SelectChip
                  key={group.id}
                  icon={selected ? 'check' : group.icon}
                  selected={selected}
                  mode={selected ? 'flat' : 'outlined'}
                  accessibilityState={{ selected }}
                  testID={`group-move-to-${group.id}`}
                  onPress={() => {
                    const category = moving;
                    setMoving(null);
                    if (category === null || selected) return;
                    void run(() => service.moveCategory({ categoryId: category.id, groupId: group.id })).then(setError);
                  }}>
                  {groupLabel(group, t)}
                </SelectChip>
              );
            })}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setMoving(null)}>{t('common.cancel')}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  group: { borderRadius: 12, padding: 12, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dim: { opacity: 0.6 },
});
