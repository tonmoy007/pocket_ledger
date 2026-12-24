import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, HelperText, Icon, Modal, Portal, Text, TextInput, useTheme } from 'react-native-paper';
import { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { useKeyboardOverlap } from '@/components/use-keyboard-overlap';
import { MotionView } from '@/components/motion-view';
import { categoryNameKey, usesDefaultLabel, type Category } from '@/domain/category/category';
import { matchesSearch } from '@/domain/category/category-ranking';
import { categoryLabel } from '@/features/receipt/category-label';
import { formatCount } from '@/localization/format';
import { translate, useTranslation, type TranslationKey } from '@/localization/i18n';

import { CategoryBadge } from './category-badge';

/** Categories always shown in the row; the rest are one tap away in the sheet. */
export const SMART_ROW_SIZE = 3;

const LAYOUT = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);
const ENTER = FadeIn.duration(180).reduceMotion(ReduceMotion.System);

export type CreateCategoryOutcome = { readonly ok: true; readonly category: Category } | { readonly ok: false; readonly message: string };

interface CategoryPickerProps {
  /** Live categories that fit the entry's type, best first. */
  readonly categories: readonly Category[];
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  /** Makes a category from what was typed in the search, already fitting the entry's type. */
  readonly onCreate: (name: string) => Promise<CreateCategoryOutcome>;
  readonly onManage: () => void;
  /** A one-line reason shown under the row, for a suggested category (slice 3). */
  readonly hint?: string | null;
}

/** Every name a category answers to: as shown, as stored, and a default's name in both languages. */
function namesOf(category: Category, shown: string): string[] {
  const names = [shown, category.name];
  if (usesDefaultLabel(category)) {
    const key = `categories.${category.id}` as TranslationKey;
    names.push(translate('en', key), translate('bn', key));
  }
  return names;
}

/**
 * The entry form's category field (brainstorm: "smart row"): the best few categories as large
 * chips, the chosen one always among them, and "More" for a searchable sheet that can also make
 * a new category from the search text.
 */
export function CategoryPicker({ categories, selectedId, onSelect, onCreate, onManage, hint }: CategoryPickerProps) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const keyboard = useKeyboardOverlap();
  const label = (category: Category) => categoryLabel(category, t, category.name);

  const row = useMemo(() => {
    const top = categories.slice(0, SMART_ROW_SIZE);
    const selected = categories.find((category) => category.id === selectedId);
    return selected !== undefined && !top.includes(selected) ? [...top, selected] : top;
  }, [categories, selectedId]);
  const more = categories.length - row.length;

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {row.map((category) => {
          const selected = category.id === selectedId;
          return (
            <MotionView key={category.id} layout={LAYOUT} entering={ENTER}>
              <Chip
                icon={({ size }) =>
                  selected ? (
                    <Icon source="check" size={size} color={theme.colors.onPrimary} />
                  ) : (
                    <CategoryBadge icon={category.icon} color={category.color} size={size + 6} />
                  )
                }
                mode={selected ? 'flat' : 'outlined'}
                selected={selected}
                showSelectedCheck={false}
                style={[styles.chip, selected ? { backgroundColor: theme.colors.primary } : null]}
                textStyle={selected ? { color: theme.colors.onPrimary } : null}
                accessibilityState={{ selected }}
                testID={`entry-category-${category.id}`}
                onPress={() => onSelect(category.id)}>
                {label(category)}
              </Chip>
            </MotionView>
          );
        })}
        <Chip icon="dots-grid" mode="outlined" style={styles.chip} testID="entry-category-more" onPress={() => setOpen(true)}>
          {more > 0 ? t('picker.more.count', { n: formatCount(more, language) }) : t('picker.more')}
        </Chip>
      </View>
      {hint ? (
        <MotionView entering={ENTER} style={styles.hint}>
          <Icon source="creation" size={16} color={theme.colors.primary} />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="entry-category-hint">
            {hint}
          </Text>
        </MotionView>
      ) : null}

      <Portal>
        <Modal
          visible={open}
          onDismiss={() => setOpen(false)}
          style={keyboard > 0 ? { marginBottom: keyboard } : undefined}
          contentContainerStyle={[styles.sheet, { backgroundColor: theme.colors.elevation.level3 }]}>
          {open ? (
            <PickerSheet
              categories={categories}
              selectedId={selectedId}
              label={label}
              onPick={(id) => {
                setOpen(false);
                onSelect(id);
              }}
              onCreate={onCreate}
              onManage={() => {
                setOpen(false);
                onManage();
              }}
            />
          ) : null}
        </Modal>
      </Portal>
    </View>
  );
}

interface PickerSheetProps {
  readonly categories: readonly Category[];
  readonly selectedId: string | null;
  readonly label: (category: Category) => string;
  readonly onPick: (id: string) => void;
  readonly onCreate: (name: string) => Promise<CreateCategoryOutcome>;
  readonly onManage: () => void;
}

function PickerSheet({ categories, selectedId, label, onPick, onCreate, onManage }: PickerSheetProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matches = useMemo(
    () => categories.filter((category) => matchesSearch(query, namesOf(category, label(category)))),
    [categories, query, label],
  );
  const typed = query.trim();
  const exists = categories.some((category) =>
    namesOf(category, label(category)).some((name) => categoryNameKey(name) === categoryNameKey(typed)),
  );

  const create = async () => {
    setCreating(true);
    setError(null);
    const outcome = await onCreate(typed);
    setCreating(false);
    if (outcome.ok) onPick(outcome.category.id);
    else setError(outcome.message);
  };

  return (
    <View style={styles.sheetContent} testID="category-sheet">
      <TextInput
        mode="outlined"
        dense
        autoFocus
        left={<TextInput.Icon icon="magnify" />}
        placeholder={t('picker.search')}
        value={query}
        returnKeyType={typed.length > 0 && !exists ? 'done' : 'search'}
        testID="category-sheet-search"
        onChangeText={(text) => {
          setQuery(text);
          setError(null);
        }}
        onSubmitEditing={() => {
          if (matches.length === 1 && matches[0] !== undefined) onPick(matches[0].id);
          else if (typed.length > 0 && !exists && !creating) void create();
        }}
      />

      {typed.length > 0 && !exists ? (
        <Pressable
          accessibilityRole="button"
          disabled={creating}
          testID="category-sheet-create"
          onPress={() => void create()}
          style={[styles.createRow, { backgroundColor: theme.colors.primaryContainer }]}>
          <Icon source="plus-circle" size={24} color={theme.colors.onPrimaryContainer} />
          <Text variant="bodyLarge" style={[styles.flex, { color: theme.colors.onPrimaryContainer }]} numberOfLines={1}>
            {t('picker.create', { name: typed })}
          </Text>
        </Pressable>
      ) : null}
      <HelperText type="error" visible={error !== null} testID="category-sheet-error">
        {error ?? ''}
      </HelperText>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.grid}>
        {matches.map((category) => {
          const selected = category.id === selectedId;
          return (
            <Pressable
              key={category.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={label(category)}
              testID={`category-sheet-${category.id}`}
              onPress={() => onPick(category.id)}
              style={[styles.tile, { backgroundColor: selected ? theme.colors.secondaryContainer : 'transparent' }]}>
              <CategoryBadge icon={category.icon} color={category.color} size={44} />
              <Text variant="labelMedium" numberOfLines={2} style={styles.tileLabel}>
                {label(category)}
              </Text>
            </Pressable>
          );
        })}
        {matches.length === 0 && typed.length > 0 ? (
          <Text variant="bodyMedium" style={[styles.empty, { color: theme.colors.onSurfaceVariant }]}>
            {t('picker.noMatch')}
          </Text>
        ) : null}
      </ScrollView>

      <Button icon="cog-outline" onPress={onManage} testID="category-sheet-manage">
        {t('picker.manage')}
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 40,
    justifyContent: 'center',
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheet: {
    marginHorizontal: 12,
    marginTop: 48,
    marginBottom: 12,
    borderRadius: 28,
    maxHeight: '88%',
  },
  sheetContent: {
    padding: 16,
    gap: 8,
    flexShrink: 1,
  },
  createRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 16,
    minHeight: 52,
  },
  flex: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tile: {
    width: '25%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderRadius: 16,
  },
  tileLabel: {
    textAlign: 'center',
  },
  empty: {
    padding: 16,
  },
});
