import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, HelperText, IconButton, Text, TextInput, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import { FormDialogScroll } from '@/components/form-dialog';
import { KeyboardScreen } from '@/components/keyboard-screen';
import { ITEM_NAME_MAX, itemNameKey } from '@/domain/shopping/item-name';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { ShoppingError, type OtherName } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { useToastStore } from '@/stores/toast-store';

/** The other names an item goes by: add one, correct one, take one off (D-278). */
export function NamesSheet({
  itemId,
  name,
  others,
  visible,
  onClose,
  onChanged,
  onMerge,
}: {
  itemId: string;
  name: string;
  others: readonly OtherName[];
  visible: boolean;
  onClose: () => void;
  onChanged: () => void;
  onMerge: () => void;
}) {
  const { t } = useTranslation();
  const theme = useTheme();
  const service = useShoppingService();
  const [text, setText] = useState('');
  /** The name being corrected; null while a new one is typed. */
  const [editing, setEditing] = useState<string | null>(null);
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const own = others.filter((other) => other.own);
  const common = others.filter((other) => !other.own);

  const start = (other: OtherName | null) => {
    setEditing(other?.key ?? null);
    setText(other?.label ?? '');
    setProblem(null);
  };
  const failed = (error: unknown) => setProblem(error instanceof ShoppingError && error.code === 'NAME_TAKEN' ? 'shopping.item.rename.taken' : 'shopping.error.save');
  const save = () => {
    if (itemNameKey(text) === null) return;
    service.saveName(itemId, text, editing).then(() => {
      start(null);
      onChanged();
    }, failed);
  };
  const remove = (other: OtherName) => {
    service.removeName(itemId, other.key).then(() => {
      if (editing === other.key) start(null);
      onChanged();
      useToastStore.getState().show({
        message: t('shopping.names.removed', { name: other.label }),
        tone: 'neutral',
        testID: 'shopping-toast',
        action: {
          label: t('common.undo'),
          testID: 'shopping-undo',
          onPress: () => void service.saveName(itemId, other.label, null).then(onChanged, () => useToastStore.getState().show({ message: t('shopping.error.save'), tone: 'error' })),
        },
      });
    }, failed);
  };
  const close = () => {
    start(null);
    onClose();
  };

  return (
    <BottomSheet visible={visible} onDismiss={close} testID="shopping-names-sheet" accessibilityLabel={t('common.close')}>
      <KeyboardScreen style={styles.body}>
        <Text variant="titleLarge" accessibilityRole="header">
          {t('shopping.names.title', { name })}
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('shopping.names.body')}
        </Text>
        <FormDialogScroll style={styles.scroll} keyboardShouldPersistTaps="handled">
          {own.map((other) => (
            <View key={other.key} style={[styles.row, { borderColor: theme.colors.outlineVariant }]}>
              <Text variant="bodyLarge" style={styles.flex}>
                {other.label}
              </Text>
              <IconButton icon="pencil-outline" hitSlop={4} accessibilityLabel={t('shopping.names.edit', { name: other.label })} testID={`shopping-name-edit-${other.key}`} onPress={() => start(other)} />
              <IconButton icon="close" hitSlop={4} accessibilityLabel={t('shopping.names.remove', { name: other.label })} testID={`shopping-name-remove-${other.key}`} onPress={() => remove(other)} />
            </View>
          ))}
          {common.length > 0 ? (
            <View style={styles.common}>
              <Text variant="labelLarge">{t('shopping.names.common')}</Text>
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }} testID="shopping-names-common">
                {common.map((other) => other.label).join(', ')}
              </Text>
            </View>
          ) : null}
        </FormDialogScroll>
        <TextInput
          mode="outlined"
          label={t(editing === null ? 'shopping.names.new' : 'shopping.names.correct')}
          value={text}
          maxLength={ITEM_NAME_MAX}
          autoCorrect={false}
          testID="shopping-name-input"
          onChangeText={(value) => {
            setText(value);
            setProblem(null);
          }}
          onSubmitEditing={save}
        />
        {problem !== null ? (
          <HelperText type="error" testID="shopping-name-problem">
            {t(problem)}
          </HelperText>
        ) : null}
        <View style={styles.actions}>
          {problem === 'shopping.item.rename.taken' ? (
            <Button
              icon="call-merge"
              testID="shopping-name-merge"
              onPress={() => {
                start(null);
                onMerge();
              }}>
              {t('shopping.item.merge')}
            </Button>
          ) : editing !== null ? (
            <Button testID="shopping-name-cancel" onPress={() => start(null)}>
              {t('common.cancel')}
            </Button>
          ) : null}
          <Button mode="contained" disabled={itemNameKey(text) === null} testID="shopping-name-save" onPress={save}>
            {t(editing === null ? 'shopping.names.add' : 'common.save')}
          </Button>
        </View>
      </KeyboardScreen>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexShrink: 1, gap: 12 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: StyleSheet.hairlineWidth },
  common: { gap: 2, paddingVertical: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
});
