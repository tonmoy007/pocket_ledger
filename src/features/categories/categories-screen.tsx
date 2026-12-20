import { randomUUID } from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, FAB, IconButton, List, Portal, SegmentedButtons, Text, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MotionView } from '@/components/motion-view';
import { StateView } from '@/components/state-view';
import { useStateToast } from '@/components/use-state-toast';
import { canMergeInto, fitsType, usesDefaultLabel, type ManagedCategory } from '@/domain/category/category';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { CategoryError } from '@/services/category-service';
import { UndoError } from '@/services/transaction-service';
import { useCategoryService } from '@/services/use-services';

import { CategoryBadge } from './category-badge';
import { GroupsPanel } from './groups-panel';
import { CategoryEditor, type CategoryFormValues } from './category-editor';

type Tab = 'expense' | 'income' | 'groups';

type LoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly categories: readonly ManagedCategory[] };

type EditorState = { readonly open: false } | { readonly open: true; readonly category: ManagedCategory | null };

/** A saved change the snackbar can still undo; `undoId` is null for a change with nothing to undo. */
interface Notice {
  readonly message: string;
  readonly undoId: string | null;
  /** Set by `showNotice`; a new value shows a new toast with a full undo window. */
  readonly seq?: number;
}

const UNDO_DURATION_MS = 8000;
const LAYOUT = LinearTransition.duration(220).reduceMotion(ReduceMotion.System);
const ENTER = FadeIn.duration(200).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(150).reduceMotion(ReduceMotion.System);

function errorKey(error: unknown): TranslationKey {
  return error instanceof CategoryError ? `category.error.${error.code}` : 'category.error.failed';
}

/** Settings → Categories: create, edit, reorder, pin, hide and merge (SRS §5.2). */
export function CategoriesScreen() {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const service = useCategoryService();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [tab, setTab] = useState<Tab>('expense');
  const [reordering, setReordering] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [editor, setEditor] = useState<EditorState>({ open: false });
  const [editorError, setEditorError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState<ManagedCategory | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  // Each notice gets its own toast (keyed by seq), so a second notice starts its own undo window
  // instead of inheriting what is left of the first one's time.
  const noticeCount = useRef(0);
  const showNotice = useCallback((next: Notice) => {
    noticeCount.current += 1;
    setNotice({ ...next, seq: noticeCount.current });
  }, []);

  const load = useCallback(() => {
    service.listManaged().then(
      (categories) => setState({ status: 'ready', categories }),
      () => setState({ status: 'error' }),
    );
  }, [service]);

  useFocusEffect(load);

  const all = useMemo(() => (state.status === 'ready' ? state.categories : []), [state]);
  const visible = useMemo(() => (tab === 'groups' ? [] : all.filter((category) => !category.hidden && fitsType(category.type, tab))), [all, tab]);
  const hidden = useMemo(() => all.filter((category) => category.hidden), [all]);
  const label = (category: ManagedCategory) => categoryLabel(category, t, category.name);

  /** Runs a change, then reloads; shows the localized refusal instead of throwing. */
  const run = async (task: () => Promise<Notice | null>): Promise<boolean> => {
    setBusy(true);
    try {
      const done = await task();
      if (done !== null) showNotice(done);
      load();
      return true;
    } catch (error) {
      showNotice({ message: t(errorKey(error)), undoId: null });
      load();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = async (values: CategoryFormValues) => {
    if (!editor.open) return;
    const current = editor.category;
    setEditorError(null);
    setBusy(true);
    try {
      const { spendClass, ...fields } = values;
      if (current === null) {
        const id = randomUUID();
        await service.create({ id, ...fields });
        if (spendClass !== 'neutral') await service.setSpendClass(id, spendClass);
        showNotice({ message: t('category.saved'), undoId: null });
      } else {
        // Saving a built-in name as shown (perhaps translated) keeps it translated in both languages.
        const name = usesDefaultLabel(current) && values.name === label(current) ? current.name : values.name;
        // The spending kind is a preference: saved on its own, so it never conflicts with an edit or undo.
        if (spendClass !== current.spendClass) await service.setSpendClass(current.id, spendClass);
        const result = await service.update({ id: current.id, ...fields, name, expectedUpdatedAt: current.updatedAt });
        if (result.status === 'updated') showNotice({ message: t('category.undo.updated'), undoId: result.undoId });
        else if (spendClass !== current.spendClass) showNotice({ message: t('category.saved'), undoId: null });
      }
      setEditor({ open: false });
      load();
    } catch (error) {
      setEditorError(t(errorKey(error)));
    } finally {
      setBusy(false);
    }
  };

  const hide = (category: ManagedCategory) => {
    setEditor({ open: false });
    void run(async () => {
      const { undoId } = await service.hide(category.id, category.updatedAt);
      return { message: t('category.undo.hidden', { name: label(category) }), undoId };
    });
  };

  const merge = (from: ManagedCategory, into: ManagedCategory) => {
    setMerging(null);
    void run(async () => {
      const { undoId, movedCount } = await service.merge(from.id, into.id, from.updatedAt);
      return {
        message: t('category.undo.merged', { n: formatCount(movedCount, language), target: label(into) }),
        undoId,
      };
    });
  };

  const undo = (undoId: string) => {
    setNotice(null);
    void run(async () => {
      try {
        await service.undo(undoId);
        return { message: t('undo.done'), undoId: null };
      } catch (error) {
        if (error instanceof UndoError && error.code === 'ALREADY_UNDONE') return { message: t('undo.done'), undoId: null };
        if (error instanceof UndoError && error.code === 'NOT_LATEST') return { message: t('undo.error.NOT_LATEST'), undoId: null };
        return { message: t('undo.error.failed'), undoId: null };
      }
    });
  };

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (target < 0 || target >= visible.length) return;
    const ids = visible.map((category) => category.id);
    const [moved] = ids.splice(index, 1);
    if (moved === undefined) return;
    ids.splice(target, 0, moved);
    // Show the new order at once: the moved rows take the slots this tab's rows already hold.
    const byId = new Map(all.map((category) => [category.id, category]));
    const queue = ids.map((id) => byId.get(id)).filter((category): category is ManagedCategory => category !== undefined);
    const listed = new Set(ids);
    setState({
      status: 'ready',
      categories: all.map((category) => (listed.has(category.id) ? (queue.shift() ?? category) : category)),
    });
    void run(async () => {
      await service.reorder(ids);
      return null;
    });
  };

  useStateToast(
    notice === null
      ? null
      : {
          key: notice.seq ?? 0,
          message: notice.message,
          tone: 'neutral',
          duration: UNDO_DURATION_MS,
          testID: 'manage-snackbar',
          action: notice.undoId === null ? undefined : { label: t('undo.action'), testID: 'manage-undo', onPress: () => undo(notice.undoId ?? '') },
        },
    () => setNotice(null),
  );

  if (state.status === 'loading') return <StateView title={t('manage.title')} loading />;
  if (state.status === 'error') {
    return (
      <StateView
        title={t('manage.loadError')}
        icon="alert-circle-outline"
        tone="error"
        action={
          <Button mode="contained" onPress={load} testID="manage-retry">
            {t('manage.retry')}
          </Button>
        }
      />
    );
  }

  const mergeTargets = merging === null ? [] : all.filter((c) => !c.hidden && c.id !== merging.id && canMergeInto(merging.type, c.type));

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]} testID="manage-screen">
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}>
        <View style={styles.toolbar}>
          <SegmentedButtons
            style={styles.flex}
            value={tab}
            onValueChange={(value) => {
              if (value === 'expense' || value === 'income' || value === 'groups') setTab(value);
            }}
            buttons={[
              { value: 'expense', label: t('manage.tab.expense'), testID: 'manage-tab-expense' },
              { value: 'income', label: t('manage.tab.income'), testID: 'manage-tab-income' },
              { value: 'groups', label: t('groups.title'), testID: 'manage-tab-groups' },
            ]}
          />
          {tab === 'groups' ? null : (
          <Button
            mode={reordering ? 'contained-tonal' : 'text'}
            icon={reordering ? 'check' : 'swap-vertical'}
            testID="manage-reorder"
            onPress={() => setReordering((on) => !on)}>
            {t(reordering ? 'manage.reorder.done' : 'manage.reorder')}
          </Button>
          )}
        </View>
        {tab === 'groups' ? <GroupsPanel bottomInset={0} /> : null}
        {tab === 'groups' ? null : (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('manage.pinned.hint')}
          </Text>
        )}

        <View>
          {visible.map((category, index) => (
            <MotionView key={category.id} layout={LAYOUT} entering={ENTER} exiting={EXIT}>
              <Pressable
                onPress={() => {
                  if (reordering) return;
                  setEditorError(null);
                  setEditor({ open: true, category });
                }}
                android_ripple={{ color: theme.colors.surfaceVariant }}
                accessibilityRole="button"
                accessibilityLabel={label(category)}
                testID={`manage-row-${category.id}`}
                style={styles.row}>
                <CategoryBadge icon={category.icon} color={category.color} />
                <View style={styles.flex}>
                  <Text variant="bodyLarge" numberOfLines={1}>
                    {label(category)}
                  </Text>
                  <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                    {[
                      category.transactionCount === 0
                        ? t('manage.count.none')
                        : t(category.transactionCount === 1 ? 'manage.count.one' : 'manage.count', { n: formatCount(category.transactionCount, language) }),
                      ...(category.spendClass === 'essential' && category.type !== 'income' ? [t('manage.essential')] : []),
                    ].join(' · ')}
                  </Text>
                </View>
                {reordering ? (
                  <>
                    <IconButton
                      hitSlop={8}
                      icon="chevron-up"
                      disabled={index === 0 || busy}
                      accessibilityLabel={t('manage.moveUp', { name: label(category) })}
                      testID={`manage-up-${category.id}`}
                      onPress={() => move(index, -1)}
                    />
                    <IconButton
                      hitSlop={8}
                      icon="chevron-down"
                      disabled={index === visible.length - 1 || busy}
                      accessibilityLabel={t('manage.moveDown', { name: label(category) })}
                      testID={`manage-down-${category.id}`}
                      onPress={() => move(index, 1)}
                    />
                  </>
                ) : (
                  <IconButton
                    hitSlop={8}
                    icon={category.pinned ? 'pin' : 'pin-outline'}
                    iconColor={category.pinned ? theme.colors.primary : theme.colors.onSurfaceVariant}
                    selected={category.pinned}
                    accessibilityLabel={t(category.pinned ? 'manage.unpin' : 'manage.pin', { name: label(category) })}
                    accessibilityState={{ selected: category.pinned }}
                    testID={`manage-pin-${category.id}`}
                    onPress={() =>
                      void run(async () => {
                        await service.setPinned(category.id, !category.pinned);
                        return null;
                      })
                    }
                  />
                )}
              </Pressable>
            </MotionView>
          ))}
        </View>

        {hidden.length > 0 && tab !== 'groups' ? (
          <List.Accordion
            title={t('manage.hidden', { n: formatCount(hidden.length, language) })}
            expanded={showHidden}
            onPress={() => setShowHidden((open) => !open)}
            left={(props) => <List.Icon {...props} icon="eye-off-outline" />}
            testID="manage-hidden">
            <Text variant="bodySmall" style={[styles.hiddenBody, { color: theme.colors.onSurfaceVariant }]}>
              {t('manage.hidden.body')}
            </Text>
            {hidden.map((category) => (
              <View key={category.id} style={[styles.row, styles.dim]}>
                <CategoryBadge icon={category.icon} color={category.color} size={32} />
                <Text variant="bodyLarge" style={styles.flex} numberOfLines={1}>
                  {label(category)}
                </Text>
                <Button
                  compact
                  disabled={busy}
                  testID={`manage-unhide-${category.id}`}
                  onPress={() =>
                    void run(async () => {
                      await service.unhide(category.id);
                      return null;
                    })
                  }>
                  {t('manage.unhide')}
                </Button>
              </View>
            ))}
          </List.Accordion>
        ) : null}
      </ScrollView>

      {tab === 'groups' ? null : (
      <FAB
        icon="plus"
        label={t('manage.new')}
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        testID="manage-new"
        onPress={() => {
          setEditorError(null);
          setEditor({ open: true, category: null });
        }}
      />
      )}

      <CategoryEditor
        visible={editor.open}
        category={editor.open ? editor.category : null}
        newType={tab === 'groups' ? 'expense' : tab}
        error={editorError}
        busy={busy}
        onDismiss={() => setEditor({ open: false })}
        onSave={(values) => void save(values)}
        onHide={hide}
        onMerge={(category) => {
          setEditor({ open: false });
          setMerging(category);
        }}
      />

      <Portal>
        <Dialog visible={merging !== null} onDismiss={() => setMerging(null)} testID="merge-dialog">
          {merging !== null ? (
            <>
              <Dialog.Title>{t('merge.title', { name: label(merging) })}</Dialog.Title>
              <Dialog.ScrollArea style={styles.mergeArea}>
                <ScrollView>
                  <Text variant="bodyMedium" style={styles.mergeBody}>
                    {t('merge.body', { n: formatCount(merging.transactionCount, language), name: label(merging) })}
                  </Text>
                  {mergeTargets.length === 0 ? <Text variant="bodyMedium">{t('merge.none')}</Text> : null}
                  {mergeTargets.map((target) => (
                    <List.Item
                      key={target.id}
                      title={label(target)}
                      left={() => <CategoryBadge icon={target.icon} color={target.color} size={32} />}
                      testID={`merge-into-${target.id}`}
                      onPress={() => merge(merging, target)}
                    />
                  ))}
                </ScrollView>
              </Dialog.ScrollArea>
              <Dialog.Actions>
                <Button onPress={() => setMerging(null)}>{t('editor.cancel')}</Button>
              </Dialog.Actions>
            </>
          ) : null}
        </Dialog>
      </Portal>

    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 8,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 4,
  },
  dim: {
    opacity: 0.75,
  },
  hiddenBody: {
    paddingBottom: 8,
  },
  fab: {
    position: 'absolute',
    right: 16,
  },
  mergeArea: {
    maxHeight: 420,
    paddingHorizontal: 0,
  },
  mergeBody: {
    paddingHorizontal: 24,
    paddingVertical: 8,
  },
});
