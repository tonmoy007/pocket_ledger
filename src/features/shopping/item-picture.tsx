import { Image, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';

import { itemDisplayName } from '@/domain/shopping/item-list';
import { itemLetter } from '@/domain/shopping/item-name';
import { defaultPicture, isItemPicture, type PicturedItem } from '@/domain/shopping/item-pictures';
import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';

import { PICTURE_FILES } from './picture-files';

/**
 * An item's photo, else the picture or icon the user picked, else the app's own picture for it (D-296),
 * else its first letter. The same everywhere an item shows. Decorative: the name next to it carries the
 * meaning.
 */
export function ItemPicture({
  item,
  image,
  size = 36,
}: {
  item: PicturedItem;
  image?: string | null;
  size?: number;
}) {
  const theme = useTheme();
  const { language } = useTranslation();
  const own = item.icon !== null && !isItemPicture(item.icon) ? item.icon : null;
  const picture = item.icon !== null && isItemPicture(item.icon) ? item.icon : defaultPicture(item);
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: withAlpha(theme.colors.onSurface, 0.1) }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden>
      {image != null ? (
        <Image source={{ uri: `data:image/jpeg;base64,${image}` }} style={{ width: size, height: size }} />
      ) : own !== null ? (
        <Icon source={own} size={size * 0.62} color={theme.colors.primary} />
      ) : picture !== null ? (
        <Image source={PICTURE_FILES[picture]} style={{ width: size * 0.72, height: size * 0.72 }} />
      ) : (
        <Text allowFontScaling={false} style={[styles.letter, { fontSize: size * 0.44, lineHeight: size * 0.7, color: theme.colors.onSurfaceVariant }]}>
          {itemLetter(itemDisplayName(item, language))}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  letter: { fontWeight: '700' },
});
