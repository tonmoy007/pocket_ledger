import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, HelperText, Icon, Modal, Portal, SegmentedButtons, Text, TextInput, useTheme } from 'react-native-paper';
import { ReduceMotion, ZoomIn } from 'react-native-reanimated';

import { useKeyboardOverlap } from '@/components/use-keyboard-overlap';
import { ActionButton } from '@/components/action-button';
import { MotionView } from '@/components/motion-view';
import { CATEGORY_NAME_MAX, SPEND_CLASSES, type ManagedCategory } from '@/domain/category/category';
import { CATEGORY_COLORS, CATEGORY_ICONS } from '@/domain/category/category-style';
import type { CategoryType, SpendClass } from '@/domain/category/default-categories';
import { categoryLabel } from '@/features/receipt/category-label';
import { useTranslation } from '@/localization/i18n';

import { CategoryBadge } from './category-badge';

export interface CategoryFormValues {
  readonly name: string;
  readonly icon: string;
  readonly color: string;
  readonly type: CategoryType;
  readonly spendClass: SpendClass;
}

interface CategoryEditorProps {
  readonly visible: boolean;
  /** The category being edited, or null to make a new one. */
  readonly category: ManagedCategory | null;
  /** Type preselected for a new category. */
  readonly newType: CategoryType;
  /** A localized message to show under the form, or null. */
  readonly error: string | null;
  readonly busy: boolean;
  readonly onDismiss: () => void;
  readonly onSave: (values: CategoryFormValues) => void;
  readonly onHide: (category: ManagedCategory) => void;
  readonly onMerge: (category: ManagedCategory) => void;
}

/** The options, with the category's own value first when it is not one of them (a default's seeded colour). */
function withCurrent(options: readonly string[], current: string | undefined): readonly string[] {
  return current === undefined || options.includes(current) ? options : [current, ...options];
}

export function CategoryEditor(props: CategoryEditorProps) {
  const theme = useTheme();
  const { visible, busy, onDismiss, category } = props;
  const keyboard = useKeyboardOverlap();
  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={busy ? undefined : onDismiss}
        style={keyboard > 0 ? { marginBottom: keyboard } : undefined}
        contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.elevation.level3 }]}>
        {/* Keyed so each opening starts from the category's stored values. */}
        {visible ? <EditorBody key={category?.id ?? 'new'} {...props} /> : null}
      </Modal>
    </Portal>
  );
}

function EditorBody({ category, newType, error, busy, onDismiss, onSave, onHide, onMerge }: CategoryEditorProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [values, setValues] = useState<CategoryFormValues>(() =>
    category === null
      ? { name: '', icon: 'shopping', color: CATEGORY_COLORS[0], type: newType, spendClass: 'neutral' }
      : {
          name: categoryLabel(category, t, category.name),
          icon: category.icon,
          color: category.color,
          type: category.type,
          spendClass: category.spendClass,
        },
  );

  const set = (patch: Partial<CategoryFormValues>) => setValues((current) => ({ ...current, ...patch }));
  const trimmed = values.name.trim();
  const icons = withCurrent(CATEGORY_ICONS, category?.icon);
  const colors = withCurrent(CATEGORY_COLORS, category?.color);

  return (
    <View style={styles.container}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={styles.container}
        contentContainerStyle={styles.content}
        testID="category-editor">
        <Text variant="titleLarge" accessibilityRole="header">
          {t(category === null ? 'editor.title.new' : 'editor.title.edit')}
        </Text>

        <View style={styles.preview}>
          <MotionView key={`${values.icon}${values.color}`} entering={ZoomIn.duration(180).reduceMotion(ReduceMotion.System)}>
            <CategoryBadge icon={values.icon} color={values.color} size={56} />
          </MotionView>
          <Text variant="titleMedium" numberOfLines={1} style={styles.flex}>
            {trimmed.length > 0 ? trimmed : t('editor.name')}
          </Text>
        </View>

        <TextInput
          mode="outlined"
          label={t('editor.name')}
          value={values.name}
          maxLength={CATEGORY_NAME_MAX}
          autoFocus={category === null}
          returnKeyType="done"
          testID="category-editor-name"
          onChangeText={(name) => set({ name })}
        />
        {category?.isDefault ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {t('editor.default.note')}
          </Text>
        ) : null}

        <Text variant="titleSmall">{t('editor.type')}</Text>
        <SegmentedButtons
          value={values.type}
          onValueChange={(type) => {
            if (type === 'expense' || type === 'income' || type === 'both') set({ type });
          }}
          buttons={(['expense', 'income', 'both'] as const).map((type) => ({
            value: type,
            label: t(`editor.type.${type}`),
            testID: `category-editor-type-${type}`,
          }))}
        />

        {values.type !== 'income' ? (
          <>
            <Text variant="titleSmall">{t('editor.spendClass')}</Text>
            <SegmentedButtons
              value={values.spendClass}
              onValueChange={(value) => {
                const spendClass = SPEND_CLASSES.find((option) => option === value);
                if (spendClass !== undefined) set({ spendClass });
              }}
              buttons={SPEND_CLASSES.map((spendClass) => ({
                value: spendClass,
                label: t(`editor.spendClass.${spendClass}`),
                testID: `category-editor-class-${spendClass}`,
              }))}
            />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {t('editor.spendClass.body')}
            </Text>
          </>
        ) : null}

        <Text variant="titleSmall">{t('editor.icon')}</Text>
        <View style={styles.grid}>
          {icons.map((icon) => {
            const selected = icon === values.icon;
            return (
              <Pressable
                key={icon}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t('editor.icon.option', { name: icon.replace(/-/g, ' ') })}
                testID={`category-editor-icon-${icon}`}
                onPress={() => set({ icon })}
                style={[
                  styles.iconTile,
                  {
                    backgroundColor: selected ? values.color : theme.colors.surfaceVariant,
                    borderColor: selected ? theme.colors.onSurface : 'transparent',
                  },
                ]}>
                <Icon source={icon} size={22} color={selected ? '#FFFFFF' : theme.colors.onSurfaceVariant} />
              </Pressable>
            );
          })}
        </View>

        <Text variant="titleSmall">{t('editor.color')}</Text>
        <View style={styles.grid}>
          {colors.map((color, index) => {
            const selected = color === values.color;
            return (
              <Pressable
                key={color}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t('editor.color.option', { n: index + 1 })}
                testID={`category-editor-color-${index}`}
                onPress={() => set({ color })}
                style={[styles.swatch, { backgroundColor: color, borderColor: selected ? theme.colors.onSurface : 'transparent' }]}>
                {selected ? <Icon source="check" size={20} color="#FFFFFF" /> : null}
              </Pressable>
            );
          })}
        </View>

        {category !== null ? (
          <View style={styles.secondary}>
            <Button icon="call-merge" disabled={busy} testID="category-editor-merge" onPress={() => onMerge(category)}>
              {t('editor.merge')}
            </Button>
            <Button
              icon="eye-off-outline"
              textColor={theme.colors.error}
              disabled={busy}
              testID="category-editor-hide"
              onPress={() => onHide(category)}>
              {t('editor.hide')}
            </Button>
          </View>
        ) : null}
      </ScrollView>
      {/* Save stays in view: the icon grid is taller than most screens. */}
      <View style={[styles.footer, { borderTopColor: theme.colors.outlineVariant }]}>
        <HelperText type="error" visible={error !== null} testID="category-editor-error">
          {error ?? ''}
        </HelperText>
        <View style={styles.actions}>
          <Button onPress={onDismiss} disabled={busy} testID="category-editor-cancel">
            {t('editor.cancel')}
          </Button>
          <ActionButton
            kind="leave"
            mode="contained"
            label={t('editor.save')}
            busyLabel={t('action.saving')}
            failedLabel={t('common.retry')}
            reason={error ?? undefined}
            status={busy ? 'busy' : error !== null ? 'failed' : 'idle'}
            disabled={trimmed.length === 0}
            testID="category-editor-save"
            onPress={() => onSave({ ...values, name: trimmed })}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    marginHorizontal: 12,
    marginTop: 48,
    marginBottom: 12,
    borderRadius: 28,
    maxHeight: '92%',
  },
  container: {
    flexShrink: 1,
  },
  content: {
    padding: 20,
    gap: 12,
  },
  footer: {
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  flex: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  secondary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
});
