import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Chip, Dialog, Divider, Icon, Portal, Surface, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { SelectChip } from '@/components/select-chip';
import { MotionView } from '@/components/motion-view';
import type { Category } from '@/domain/category/category';
import type { CategoryGroup } from '@/domain/category/groups';
import type { CategoryShare, DetectLine, LineCategory, LineReason } from '@/domain/lines/detector';
import { groupLabel } from '@/features/categories/group-label';
import { formatCount } from '@/localization/format';
import { useTranslation, type TranslationKey } from '@/localization/i18n';

import { categoryLabel } from './category-label';

/**
 * The receipt's lines grouped by category (D-107): a share bar, each category with its lines and
 * a one-line reason, "? Check" on unsure lines, and a picker grouped by parent group. The split
 * offer (D-109) sits in the share bar. Nothing here changes an amount.
 */

type Money = (minor: number) => string;

export interface LineCategoriesPanelProps {
  readonly lines: readonly DetectLine[];
  readonly placed: ReadonlyMap<string, LineCategory>;
  readonly shares: readonly CategoryShare[];
  readonly categories: readonly Category[];
  readonly groups: readonly CategoryGroup[];
  readonly groupOf: ReadonlyMap<string, string>;
  /** Categories worth their own part; empty when a split is not offered. */
  readonly splitParts: readonly CategoryShare[];
  readonly money: Money;
  onPick(lineId: string, categoryId: string): void;
  onConfirm(lineId: string): void;
  onSplit(): void;
}

export function reasonKey(reason: LineReason): { key: TranslationKey; params?: Record<string, string> } {
  switch (reason.kind) {
    case 'memory':
      return { key: 'lines.reason.memory' };
    case 'list':
      return { key: 'lines.reason.list', params: { word: reason.key } };
    case 'shop':
      return { key: `lines.reason.shop.${reason.shopType}` as TranslationKey };
    case 'learned':
      return { key: 'lines.reason.learned' };
    case 'model':
      return { key: 'lines.reason.model' };
    case 'user':
      return { key: 'lines.reason.user' };
    case 'fallback':
      return { key: 'lines.reason.fallback' };
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

export function LineCategoriesPanel(props: LineCategoriesPanelProps) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [picking, setPicking] = useState<string | null>(null);
  const byId = new Map(props.categories.map((category) => [category.id, category]));
  const label = (id: string) => {
    const category = byId.get(id);
    return category ? categoryLabel(category, t, category.name) : t('transactions.uncategorized');
  };
  const count = (value: number) => formatCount(value, language);
  const pickingLine = picking === null ? null : props.lines.find((line) => line.id === picking);
  const unsure = props.lines.filter((line) => props.placed.get(line.id)?.band === 'unsure').length;

  if (props.lines.length === 0 || props.shares.length === 0) return null;

  return (
    <View style={styles.section} testID="review-lines">
      <View style={styles.rowBetween}>
        <Text variant="titleSmall">{t('lines.title')}</Text>
        {unsure > 0 ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} testID="review-lines-unsure">
            {t('lines.unsure', { n: count(unsure) })}
          </Text>
        ) : null}
      </View>

      <Surface mode="flat" elevation={1} style={styles.card}>
        <View style={styles.bar} accessible accessibilityLabel={props.shares.map((share) => `${label(share.categoryId)} ${share.percent}%`).join(', ')} testID="review-share-bar">
          {props.shares.map((share) => (
            <View
              key={share.categoryId}
              style={{ flex: Math.max(share.totalMinor, 1), backgroundColor: byId.get(share.categoryId)?.color ?? theme.colors.outline }}
            />
          ))}
        </View>
        <View style={styles.legend}>
          {props.shares.map((share) => (
            <Text key={share.categoryId} variant="bodySmall">
              {`${label(share.categoryId)} ${count(share.percent)}%`}
            </Text>
          ))}
        </View>
        {props.splitParts.length >= 2 ? (
          <MotionView entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.split}>
            <Text variant="bodySmall" style={[styles.flex, { color: theme.colors.onSurfaceVariant }]}>
              {t('lines.split.body')}
            </Text>
            <Button compact mode="outlined" icon="call-split" testID="review-split-offer" onPress={props.onSplit}>
              {t('lines.split.action', { n: count(props.splitParts.length) })}
            </Button>
          </MotionView>
        ) : null}
      </Surface>

      {props.shares.map((share) => (
        <MotionView key={share.categoryId} layout={LinearTransition.reduceMotion(ReduceMotion.System)}>
          <Surface mode="flat" elevation={1} style={styles.card} testID={`review-lines-${share.categoryId}`}>
            <View style={styles.rowBetween}>
              <Text variant="labelLarge">{label(share.categoryId)}</Text>
              <Text variant="labelLarge">{props.money(share.totalMinor)}</Text>
            </View>
            {props.lines
              .filter((line) => props.placed.get(line.id)?.categoryId === share.categoryId)
              .map((line, index) => {
                const placed = props.placed.get(line.id);
                if (placed === undefined) return null;
                const reason = reasonKey(placed.reason);
                return (
                  <View key={line.id}>
                    {index > 0 ? <Divider /> : null}
                    <TouchableRipple
                      accessibilityRole="button"
                      accessibilityHint={t('lines.change.hint')}
                      testID={`review-line-${line.id}`}
                      onPress={() => setPicking(line.id)}>
                      <View style={styles.line}>
                        <View style={styles.flex}>
                          <Text variant="bodyMedium" numberOfLines={1}>
                            {line.name}
                          </Text>
                          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} numberOfLines={1}>
                            {t(reason.key, reason.params)}
                          </Text>
                        </View>
                        {placed.band === 'unsure' ? (
                          <Chip compact icon="help-circle-outline" testID={`review-line-check-${line.id}`} onPress={() => props.onConfirm(line.id)}>
                            {t('lines.check')}
                          </Chip>
                        ) : null}
                        <Text variant="bodyMedium">{line.totalMinor === null ? '—' : props.money(line.totalMinor)}</Text>
                      </View>
                    </TouchableRipple>
                  </View>
                );
              })}
          </Surface>
        </MotionView>
      ))}

      <Portal>
        <Dialog visible={pickingLine != null} onDismiss={() => setPicking(null)} testID="review-line-picker">
          <Dialog.Title numberOfLines={2}>{pickingLine?.name ?? ''}</Dialog.Title>
          <Dialog.ScrollArea style={styles.pickerArea}>
            <ScrollView>
              {props.groups.map((group) => {
                const inGroup = props.categories.filter((category) => (props.groupOf.get(category.id) ?? 'grp_other') === group.id);
                if (inGroup.length === 0) return null;
                return (
                  <View key={group.id} style={styles.pickerGroup}>
                    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      {groupLabel(group, t)}
                    </Text>
                    <View style={styles.wrap}>
                      {inGroup.map((category) => {
                        const selected = pickingLine != null && props.placed.get(pickingLine.id)?.categoryId === category.id;
                        return (
                          <SelectChip
                            key={category.id}
                            icon={selected ? 'check' : category.icon}
                            selected={selected}
                            mode={selected ? 'flat' : 'outlined'}
                            accessibilityState={{ selected }}
                            testID={`review-line-pick-${category.id}`}
                            onPress={() => {
                              if (pickingLine != null) props.onPick(pickingLine.id, category.id);
                              setPicking(null);
                            }}>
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
            <Button onPress={() => setPicking(null)}>{t('common.cancel')}</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

/** Small header chips under the shop field when the shop was not read for sure (D-119). */
export function ShopChips({ chips, current, onPick }: { chips: readonly string[]; current: string; onPick(name: string): void }) {
  const { t } = useTranslation();
  if (chips.length === 0) return null;
  return (
    <View style={styles.wrap} testID="review-shop-chips">
      <Icon source="storefront-outline" size={18} />
      <Text variant="bodySmall">{t('lines.shop.which')}</Text>
      {chips.map((chip, index) => (
        <SelectChip key={chip} compact selected={current.trim() === chip} testID={`review-shop-chip-${index}`} onPress={() => onPick(chip)}>
          {chip}
        </SelectChip>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  card: { borderRadius: 12, padding: 12, gap: 8 },
  bar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 },
  split: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, minHeight: 48 },
  flex: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  pickerArea: { maxHeight: 420, paddingHorizontal: 16 },
  pickerGroup: { gap: 6, paddingVertical: 8 },
});
