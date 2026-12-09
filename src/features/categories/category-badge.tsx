import { StyleSheet, View } from 'react-native';
import { Icon } from 'react-native-paper';

/** A category's icon on its colour. Decorative: the name next to it carries the meaning. */
export function CategoryBadge({ icon, color, size = 40 }: { icon: string; color: string; size?: number }) {
  return (
    <View
      style={[styles.badge, { width: size, height: size, borderRadius: size / 2, backgroundColor: color }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden>
      <Icon source={icon} size={size * 0.55} color="#FFFFFF" />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
