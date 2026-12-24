import { Image, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';

import { itemDisplayName, itemIcon } from '@/domain/shopping/item-list';
import { itemLetter } from '@/domain/shopping/item-name';
import { useTranslation } from '@/localization/i18n';

/** An item's photo, else its icon, else its first letter. Decorative: the name next to it carries the meaning. */
export function ItemPicture({
  item,
  image,
  size = 36,
}: {
  item: { readonly name: string | null; readonly builtinKey: string | null; readonly icon: string | null };
  image?: string | null;
  size?: number;
}) {
  const theme = useTheme();
  const { language } = useTranslation();
  const icon = itemIcon(item);
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: theme.colors.primaryContainer }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden>
      {image != null ? (
        <Image source={{ uri: `data:image/jpeg;base64,${image}` }} style={{ width: size, height: size }} />
      ) : icon !== null ? (
        <Icon source={icon} size={size * 0.58} color={theme.colors.onPrimaryContainer} />
      ) : (
        <Text allowFontScaling={false} style={[styles.letter, { fontSize: size * 0.44, lineHeight: size * 0.7, color: theme.colors.onPrimaryContainer }]}>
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
