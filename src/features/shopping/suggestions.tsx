import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Chip, IconButton, Text, TouchableRipple, useTheme } from 'react-native-paper';
import { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { MotionView } from '@/components/motion-view';
import { itemDisplayName } from '@/domain/shopping/item-list';
import { formatCount } from '@/localization/format';
import { useTranslation } from '@/localization/i18n';
import type { ItemView, Suggestion, SuggestionsView } from '@/services/shopping-service';
import { DURATION, SUBTLE_RIPPLE } from '@/theme/motion';

import { ItemPicture } from './item-picture';
import { reasonText } from './shopping-text';

const SHOWN = 5;
const LAYOUT = LinearTransition.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const ENTER = FadeIn.duration(DURATION.list).reduceMotion(ReduceMotion.System);
const EXIT = FadeOut.duration(DURATION.list).reduceMotion(ReduceMotion.System);

/**
 * Under the list: what is probably due, each with its reason, and quick buttons for daily items. It
 * says when something is usually bought and when last, never what is left at home (D-231).
 */
export function Suggestions({
  view,
  images,
  onAdd,
  onNotNow,
  onOpen,
}: {
  view: SuggestionsView;
  images: ReadonlyMap<string, string>;
  onAdd: (item: ItemView) => void;
  onNotNow: (item: ItemView) => void;
  onOpen: (item: ItemView) => void;
}) {
  const { t, language } = useTranslation();
  const theme = useTheme();
  const [all, setAll] = useState(false);
  const { due, often, today } = view;
  const shown = all ? due : due.slice(0, SHOWN);

  const row = ({ item, rhythm }: Suggestion) => {
    const name = itemDisplayName(item, language);
    const reason = reasonText(rhythm, today, t, language);
    return (
      <MotionView key={item.id} entering={ENTER} exiting={EXIT} layout={LAYOUT}>
        <View style={[styles.row, { borderColor: theme.colors.outlineVariant }]}>
          <TouchableRipple
            style={styles.flex}
            rippleColor={SUBTLE_RIPPLE}
            accessibilityRole="button"
            accessibilityLabel={`${name}. ${reason}`}
            accessibilityHint={t('shopping.suggest.dates')}
            testID={`shopping-suggestion-${item.id}`}
            onPress={() => onOpen(item)}>
            <View style={styles.main}>
              <ItemPicture item={item} image={images.get(item.id)} />
              <View style={styles.flex}>
                <Text variant="bodyLarge">{name}</Text>
                <Text variant="bodySmall" style={[styles.tabular, { color: theme.colors.onSurfaceVariant }]}>
                  {reason}
                </Text>
              </View>
            </View>
          </TouchableRipple>
          <IconButton icon="close" size={22} hitSlop={6} style={styles.action} accessibilityLabel={t('shopping.suggest.notNow', { name })} testID={`shopping-not-now-${item.id}`} onPress={() => onNotNow(item)} />
          <IconButton icon="plus" mode="contained-tonal" containerColor={theme.colors.secondaryContainer} iconColor={theme.colors.onSecondaryContainer} size={22} hitSlop={6} style={styles.action} accessibilityLabel={t('shopping.suggest.add', { name })} testID={`shopping-suggest-add-${item.id}`} onPress={() => onAdd(item)} />
        </View>
      </MotionView>
    );
  };

  return (
    <>
      {due.length > 0 ? (
        <View style={styles.section} testID="shopping-suggestions">
          <Text variant="titleMedium" accessibilityRole="header">
            {t('shopping.suggest.title')}
          </Text>
          {shown.map(row)}
          {due.length > shown.length ? (
            <Button style={styles.start} testID="shopping-suggest-more" onPress={() => setAll(true)}>
              {t('shopping.suggest.more', { n: formatCount(due.length - shown.length, language) })}
            </Button>
          ) : null}
        </View>
      ) : null}
      {often.length > 0 ? (
        <View style={styles.section} testID="shopping-often">
          <Text variant="titleMedium" accessibilityRole="header">
            {t('shopping.suggest.often')}
          </Text>
          <View style={styles.chips}>
            {often.map((item) => {
              const name = itemDisplayName(item, language);
              return (
                <Chip key={item.id} mode="outlined" icon="plus" accessibilityLabel={t('shopping.suggest.add', { name })} testID={`shopping-often-${item.id}`} onPress={() => onAdd(item)}>
                  {name}
                </Chip>
              );
            })}
          </View>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { marginTop: 28 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  main: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 8 },
  action: { marginHorizontal: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  start: { alignSelf: 'flex-start' },
  tabular: { fontVariant: ['tabular-nums'] },
});
