import { randomUUID } from 'expo-crypto';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Dialog, FAB, HelperText, Icon, IconButton, List, Portal, SegmentedButtons, Surface, Text, TextInput, useTheme } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FormDialog, FormDialogScroll } from '@/components/form-dialog';
import { SelectChip } from '@/components/select-chip';
import { StateView } from '@/components/state-view';
import { fitsType, type Category } from '@/domain/category/category';
import { MAX_AMOUNT_MINOR, formatAmount, formatAmountForInput, parseAmountToMinor } from '@/domain/money/money';
import {
  QUICK_ADD_LIMIT,
  QUICK_ADD_NAME_MAX,
  quickAddCategory,
  quickAddNameKey,
  removeQuickAddItem,
  upsertQuickAddItem,
  type QuickAddItem,
} from '@/domain/quick-add/quick-add';
import { ENTRY_TEXT_LIMITS } from '@/domain/transaction/manual-entry';
import type { Sphere, TransactionType } from '@/domain/transaction/transaction';
import { CategoryBadge } from '@/features/categories/category-badge';
import { categoryLabel } from '@/features/receipt/category-label';
import { DescriptionOffers, PayeeOffers } from '@/features/suggest/text-offers';
import { useEntryTexts } from '@/features/suggest/use-entry-texts';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useLedgerService, useSettingsService } from '@/services/use-services';
import { useSettingsStore } from '@/stores/settings-store';

type CategoriesState = { readonly status: 'loading' } | { readonly status: 'error' } | { readonly status: 'ready'; readonly list: readonly Category[] };
type EditorState = { readonly mode: 'new' } | { readonly mode: 'edit'; readonly item: QuickAddItem };

/** Settings › Quick add items (D-194): presets whose amount alone changes at entry time. */
export function QuickAddSettingsScreen() {
  const { t, moneyFormat } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const ledger = useLedgerService();
  const settingsService = useSettingsService();
  const items = useSettingsStore((state) => state.quickAddItems);
  const businessMode = useSettingsStore((state) => state.businessMode);
  const lastSphere = useSettingsStore((state) => state.lastSphere);
  const [categories, setCategories] = useState<CategoriesState>({ status: 'loading' });
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleting, setDeleting] = useState<QuickAddItem | null>(null);
  const [error, setError] = useState<'delete' | null>(null);

  const load = useCallback(() => {
    ledger.listCategories().then(
      (list) => setCategories({ status: 'ready', list }),
      () => setCategories({ status: 'error' }),
    );
  }, [ledger]);
  useFocusEffect(load);

  const saveItem = async (item: QuickAddItem) => {
    await settingsService.setQuickAddItems(upsertQuickAddItem(items, item));
    setError(null);
    setEditor(null);
  };

  const deleteItem = async (item: QuickAddItem) => {
    setDeleting(null);
    try {
      await settingsService.setQuickAddItems(removeQuickAddItem(items, item.id));
      setError(null);
    } catch {
      setError('delete');
    }
  };

  if (categories.status === 'loading') return <StateView loading title={t('quickAdd.title')} />;
  if (categories.status === 'error') {
    return (
      <StateView
        tone="error"
        icon="alert-circle-outline"
        title={t('learned.error')}
        action={
          <Button mode="contained" onPress={load}>
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.colors.background }]} testID="quick-add-settings">
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 96 }]}>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('quickAdd.intro')}
        </Text>
        {items.length === 0 ? (
          <StateView icon="lightning-bolt-outline" title={t('quickAdd.empty')} body={t('quickAdd.empty.body')} testID="quick-add-empty" />
        ) : (
          items.map((item) => {
            const category = quickAddCategory(item, categories.list);
            return (
              <Surface key={item.id} mode="flat" elevation={1} style={styles.card}>
                <List.Item
                  title={item.name}
                  description={`${t(item.type === 'expense' ? 'transactions.type.expense' : 'transactions.type.income')} · ${
                    category === null ? t('quickAdd.categoryMissing') : categoryLabel(category, t, category.name)
                  }`}
                  left={() =>
                    category === null ? (
                      <Icon source="help-circle-outline" size={32} color={theme.colors.error} />
                    ) : (
                      <CategoryBadge icon={category.icon} color={category.color} size={36} />
                    )
                  }
                  right={() => (
                    <View style={styles.rowRight}>
                      <Text variant="titleSmall" style={styles.tabular}>
                        {formatAmount(item.defaultAmountMinor, moneyFormat)}
                      </Text>
                      <IconButton
                        hitSlop={8}
                        icon="trash-can-outline"
                        accessibilityLabel={t('quickAdd.row.delete', { name: item.name })}
                        testID={`quick-add-row-delete-${item.id}`}
                        onPress={() => setDeleting(item)}
                      />
                    </View>
                  )}
                  onPress={() => {
                    setError(null);
                    setEditor({ mode: 'edit', item });
                  }}
                  testID={`quick-add-row-${item.id}`}
                />
              </Surface>
            );
          })
        )}
        {error === 'delete' ? (
          <HelperText type="error" testID="quick-add-delete-error">
            {t('quickAdd.delete.error')}
          </HelperText>
        ) : null}
      </ScrollView>
      <FAB
        icon="plus"
        label={t('quickAdd.add')}
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        testID="quick-add-add"
        onPress={() => {
          setError(null);
          setEditor({ mode: 'new' });
        }}
      />
      <Portal>
        {editor === null ? null : (
          <QuickAddEditor
            key={editor.mode === 'edit' ? editor.item.id : 'new'}
            editing={editor.mode === 'edit' ? editor.item : null}
            categories={categories.list}
            existing={items}
            businessMode={businessMode}
            lastSphere={lastSphere}
            onCancel={() => setEditor(null)}
            onSave={saveItem}
          />
        )}
        <Dialog visible={deleting !== null} onDismiss={() => setDeleting(null)} testID="quick-add-delete-dialog">
          <Dialog.Title>{deleting === null ? '' : t('quickAdd.delete.title', { name: deleting.name })}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('quickAdd.delete.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleting(null)} testID="quick-add-delete-cancel">
              {t('quickAdd.editor.cancel')}
            </Button>
            <Button
              textColor={theme.colors.error}
              testID="quick-add-delete-confirm"
              onPress={() => {
                if (deleting !== null) void deleteItem(deleting);
              }}>
              {t('quickAdd.delete.confirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

function QuickAddEditor({
  editing,
  categories,
  existing,
  businessMode,
  lastSphere,
  onCancel,
  onSave,
}: {
  readonly editing: QuickAddItem | null;
  readonly categories: readonly Category[];
  readonly existing: readonly QuickAddItem[];
  readonly businessMode: boolean;
  readonly lastSphere: Sphere;
  readonly onCancel: () => void;
  readonly onSave: (item: QuickAddItem) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [id] = useState(() => editing?.id ?? randomUUID());
  const initialType: TransactionType = editing?.type ?? 'expense';
  const [name, setName] = useState(editing?.name ?? '');
  const [type, setType] = useState<TransactionType>(initialType);
  const pastTexts = useEntryTexts(type);
  const [categoryId, setCategoryId] = useState<string | null>(
    editing?.categoryId ?? categories.find((category) => fitsType(category.type, initialType))?.id ?? null,
  );
  const [amount, setAmount] = useState(editing === null ? '' : formatAmountForInput(editing.defaultAmountMinor));
  const [description, setDescription] = useState(editing?.description ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [sphere, setSphere] = useState<Sphere>(editing?.sphere ?? (businessMode ? lastSphere : 'household'));
  const [error, setError] = useState<TranslationKey | null>(null);
  const [saving, setSaving] = useState(false);
  const fitting = categories.filter((category) => fitsType(category.type, type));

  const changeType = (next: TransactionType) => {
    setType(next);
    setCategoryId((current) =>
      current !== null && categories.some((category) => category.id === current && fitsType(category.type, next))
        ? current
        : (categories.find((category) => fitsType(category.type, next))?.id ?? null),
    );
    setError(null);
  };

  const save = async () => {
    const nameKey = quickAddNameKey(name);
    const amountMinor = parseAmountToMinor(amount);
    if (nameKey.length === 0 || name.trim().length > QUICK_ADD_NAME_MAX) {
      setError('quickAdd.editor.error.name');
      return;
    }
    if (existing.some((item) => item.id !== id && quickAddNameKey(item.name) === nameKey)) {
      setError('quickAdd.editor.error.nameTaken');
      return;
    }
    if (editing === null && existing.length >= QUICK_ADD_LIMIT) {
      setError('quickAdd.editor.error.limit');
      return;
    }
    if (categoryId === null || !fitting.some((category) => category.id === categoryId)) {
      setError('quickAdd.editor.error.category');
      return;
    }
    if (amountMinor === null || amountMinor <= 0 || amountMinor > MAX_AMOUNT_MINOR) {
      setError('quickAdd.editor.error.amount');
      return;
    }
    const item: QuickAddItem = {
      id,
      name,
      type,
      categoryId,
      defaultAmountMinor: amountMinor,
      description: description.trim().length === 0 ? null : description.trim(),
      notes: notes.trim().length === 0 ? null : notes.trim(),
      ...(businessMode ? { sphere } : {}),
    };
    setSaving(true);
    try {
      await onSave(item);
    } catch {
      setError('quickAdd.saveError');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog visible onDismiss={saving ? undefined : onCancel} dismissable={!saving} testID="quick-add-editor">
      <Dialog.Title>{t(editing === null ? 'quickAdd.add' : 'quickAdd.edit')}</Dialog.Title>
      <Dialog.ScrollArea style={styles.editorArea}>
        <FormDialogScroll contentContainerStyle={styles.editor}>
          <TextInput
            mode="outlined"
            label={t('quickAdd.editor.name')}
            value={name}
            maxLength={QUICK_ADD_NAME_MAX}
            onChangeText={(value) => {
              setName(value);
              setError(null);
            }}
            testID="quick-add-editor-name"
          />
          {editing === null || name !== editing.name ? (
            <PayeeOffers
              history={pastTexts}
              text={name}
              testID="quick-add-editor-name-offers"
              onPick={(value) => {
                setName(value.slice(0, QUICK_ADD_NAME_MAX));
                setError(null);
              }}
            />
          ) : null}
          <Text variant="labelLarge">{t('quickAdd.editor.type')}</Text>
          <SegmentedButtons
            value={type}
            onValueChange={(value) => {
              if (value === 'expense' || value === 'income') changeType(value);
            }}
            buttons={[
              { value: 'expense', label: t('transactions.type.expense'), testID: 'quick-add-editor-type-expense' },
              { value: 'income', label: t('transactions.type.income'), testID: 'quick-add-editor-type-income' },
            ]}
          />
          <Text variant="labelLarge">{t('quickAdd.editor.category')}</Text>
          <View style={styles.chips}>
            {fitting.map((category) => (
              <SelectChip
                key={category.id}
                mode="outlined"
                icon={category.icon}
                selected={category.id === categoryId}
                compact
                testID={`quick-add-editor-category-${category.id}`}
                onPress={() => {
                  setCategoryId(category.id);
                  setError(null);
                }}>
                {categoryLabel(category, t, category.name)}
              </SelectChip>
            ))}
          </View>
          <TextInput
            mode="outlined"
            label={t('quickAdd.editor.amount')}
            value={amount}
            keyboardType="decimal-pad"
            maxLength={16}
            onChangeText={(value) => {
              setAmount(value);
              setError(null);
            }}
            testID="quick-add-editor-amount"
          />
          <TextInput
            mode="outlined"
            label={t('quickAdd.editor.description')}
            value={description}
            maxLength={ENTRY_TEXT_LIMITS.description}
            onChangeText={setDescription}
            testID="quick-add-editor-description"
          />
          {description.length > 0 || name.trim().length > 0 ? (
            <DescriptionOffers history={pastTexts} text={description} merchant={name} categoryId={categoryId} testID="quick-add-editor-description-offers" onPick={setDescription} />
          ) : null}
          <TextInput
            mode="outlined"
            label={t('quickAdd.editor.notes')}
            value={notes}
            multiline
            maxLength={ENTRY_TEXT_LIMITS.notes}
            onChangeText={setNotes}
            testID="quick-add-editor-notes"
          />
          {businessMode ? (
            <>
              <Text variant="labelLarge">{t('quickAdd.editor.sphere')}</Text>
              <SegmentedButtons
                value={sphere}
                onValueChange={(value) => {
                  if (value === 'household' || value === 'business') setSphere(value);
                }}
                buttons={[
                  { value: 'household', label: t('quickAdd.editor.sphere.household'), testID: 'quick-add-editor-sphere-household' },
                  { value: 'business', label: t('quickAdd.editor.sphere.business'), testID: 'quick-add-editor-sphere-business' },
                ]}
              />
            </>
          ) : null}
          {error !== null ? (
            <HelperText type="error" testID="quick-add-editor-error">
              {t(error)}
            </HelperText>
          ) : null}
        </FormDialogScroll>
      </Dialog.ScrollArea>
      <Dialog.Actions>
        <Button onPress={onCancel} disabled={saving} testID="quick-add-editor-cancel">
          {t('quickAdd.editor.cancel')}
        </Button>
        <Button onPress={() => void save()} disabled={saving} testID="quick-add-editor-save">
          {t('quickAdd.editor.save')}
        </Button>
      </Dialog.Actions>
    </FormDialog>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 12 },
  card: { borderRadius: 12 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  tabular: { fontVariant: ['tabular-nums'] },
  fab: { position: 'absolute', right: 16 },
  editorArea: { paddingHorizontal: 0 },
  editor: { gap: 10, paddingHorizontal: 24, paddingVertical: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
