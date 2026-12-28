import { useRouter } from 'expo-router';
import { useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text, TouchableRipple, useTheme } from 'react-native-paper';

import { BottomSheet } from '@/components/bottom-sheet';
import type { PicturedItem } from '@/domain/shopping/item-pictures';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import type { ItemOffer } from '@/services/shopping-service';
import { useShoppingService } from '@/services/use-services';
import { useShoppingStore } from '@/stores/shopping-store';
import { SUBTLE_RIPPLE } from '@/theme/motion';

import { IconSheet } from './icon-sheet';
import { ItemPicture } from './item-picture';

/** A line of a receipt or a typed list, and all that can be done with it. */
export interface OpenedLine {
  readonly name: string;
  readonly amount: string;
  readonly itemKind: string | null;
  /** The item the line counts for, once that is known. */
  readonly item: ItemOffer | undefined;
  readonly image: string | undefined;
  /** Where the user can say which item it is; null when its receipt was deleted. */
  readonly receiptId: string | null;
  readonly categoryName: string;
  /** Left out when the category cannot be changed. */
  readonly onCategory?: () => void;
  /** Left out when the line has no place on a photo. */
  readonly onLocate?: () => void;
}

/** The item a line stands for, or what the line itself says while no item is known. */
export function picturedLine(line: { readonly name: string; readonly itemKind: string | null }, item: ItemOffer | undefined): PicturedItem {
  return item ?? { name: line.name, builtinKey: null, icon: null, itemKind: line.itemKind };
}

/** The sheet a tapped item opens (D-297): its category, its prices, its picture. */
export function useItemSheet(): { open(line: OpenedLine): void; /** Put it once at the end of the screen. */ readonly sheet: ReactElement } {
  const { t } = useTranslation();
  const router = useRouter();
  const service = useShoppingService();
  const changed = useShoppingStore((state) => state.changed);
  const [line, setLine] = useState<OpenedLine | null>(null);
  // Which sheet is up. The line stays while a sheet slides out.
  const [showing, setShowing] = useState<'actions' | 'picture' | null>(null);
  const close = () => setShowing(null);
  const item = line?.item;
  const itemId = item?.itemId ?? null;
  const receiptId = line?.receiptId ?? null;

  // A picture is saved with the tap. Every screen that shows the item reads it again, and so does the open sheet.
  const pictureChanged = (id: string) => {
    changed();
    service.item(id).then(
      ({ item: now, image }) =>
        setLine((current) => (current?.item?.itemId === id ? { ...current, item: { ...current.item, icon: now.icon }, image: image ?? undefined } : current)),
      () => undefined,
    );
  };

  const leave = (go: () => void) => () => {
    close();
    go();
  };

  return {
    open: (next) => {
      setLine(next);
      setShowing('actions');
    },
    sheet: (
      <>
        <BottomSheet visible={showing === 'actions'} onDismiss={close} testID="item-sheet" accessibilityLabel={t('common.close')}>
          {line === null ? null : (
            <>
              <View style={styles.header}>
                <ItemPicture item={picturedLine(line, item)} image={line.image} size={48} />
                <Text variant="titleMedium" style={styles.flex} accessibilityRole="header">
                  {line.name}
                </Text>
                <Text variant="titleMedium" style={styles.tabular}>
                  {line.amount}
                </Text>
              </View>
              {line.onLocate !== undefined ? <Action icon="crosshairs-gps" title="items.action.locate" testID="item-sheet-locate" onPress={leave(line.onLocate)} /> : null}
              {line.onCategory !== undefined ? (
                <Action icon="tag-outline" title="items.action.category" detail={line.categoryName} testID="item-sheet-category" onPress={leave(line.onCategory)} />
              ) : null}
              {itemId !== null ? (
                <>
                  <Action
                    icon="chart-line"
                    title="items.action.history"
                    detail={t('items.action.history.body')}
                    testID="item-sheet-history"
                    onPress={leave(() => router.push({ pathname: '/shopping/item/[id]', params: { id: itemId } }))}
                  />
                  <Action icon="image-outline" title="shopping.icon.change" detail={t('items.action.picture.body')} testID="item-sheet-picture" onPress={() => setShowing('picture')} />
                </>
              ) : receiptId === null ? null : (
                <Action
                  icon="basket-check-outline"
                  title="items.action.match"
                  detail={t('items.action.match.body')}
                  testID="item-sheet-match"
                  onPress={leave(() => router.push({ pathname: '/shopping/match', params: { receiptId } }))}
                />
              )}
            </>
          )}
        </BottomSheet>
        {item !== undefined && itemId !== null ? (
          <IconSheet
            item={{ ...item, id: itemId }}
            image={line?.image ?? null}
            visible={showing === 'picture'}
            onClose={close}
            onChanged={() => pictureChanged(itemId)}
          />
        ) : null}
      </>
    ),
  };
}

function Action({ icon, title, detail, testID, onPress }: { icon: string; title: TranslationKey; detail?: string; testID: string; onPress: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  return (
    <TouchableRipple borderless rippleColor={SUBTLE_RIPPLE} style={styles.touch} accessibilityRole="button" testID={testID} onPress={onPress}>
      <View style={styles.action}>
        <Icon source={icon} size={22} color={theme.colors.primary} />
        <View style={styles.flex}>
          <Text variant="bodyLarge">{t(title)}</Text>
          {detail !== undefined ? (
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
              {detail}
            </Text>
          ) : null}
        </View>
        <Icon source="chevron-right" size={20} color={theme.colors.onSurfaceVariant} />
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  touch: { borderRadius: 12 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingVertical: 6 },
  tabular: { fontVariant: ['tabular-nums'] },
});
