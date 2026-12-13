import { StyleSheet, View } from 'react-native';
import { useTheme } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';
import { withAlpha } from '@/theme/color';
import { tideColors, type AppTheme } from '@/theme/theme';

/**
 * Home while its first figures load (docs/ui-rules.md §7, skeleton loader): grey blocks in the
 * shape of the range switch, the money card and the quick actions, so nothing jumps when the real
 * card arrives. No spinner and no shimmer: it is usually on screen for a moment only.
 */
export function HomeSkeleton() {
  const { t } = useTranslation();
  const theme = useTheme<AppTheme>();
  const tide = tideColors(theme);
  const block = theme.colors.surfaceVariant;
  const onCard = withAlpha(tide.onSurface, 0.14);

  return (
    <View style={styles.wrap} accessible accessibilityLabel={t('home.loading')} accessibilityLiveRegion="polite" testID="home-loading">
      <View style={[styles.switch, { backgroundColor: block }]} />
      <View style={[styles.card, { backgroundColor: tide.bottom }]}>
        <View style={[styles.line, { width: '28%', backgroundColor: onCard }]} />
        <View style={[styles.big, { backgroundColor: onCard }]} />
        <View style={[styles.line, { width: '55%', backgroundColor: onCard }]} />
        <View style={[styles.bar, { backgroundColor: onCard }]} />
        <View style={styles.tiles}>
          {[0, 1, 2].map((key) => (
            <View key={key} style={[styles.tile, { backgroundColor: withAlpha(tide.tile, tide.tileOpacity) }]} />
          ))}
        </View>
      </View>
      <View style={styles.actions}>
        {[0, 1, 2, 3].map((key) => (
          <View key={key} style={[styles.action, { backgroundColor: block }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  switch: { height: 40, borderRadius: 20 },
  card: { borderRadius: 24, padding: 18, gap: 10 },
  line: { height: 12, borderRadius: 6 },
  big: { height: 36, width: '62%', borderRadius: 10 },
  bar: { height: 8, borderRadius: 4, marginTop: 6 },
  tiles: { flexDirection: 'row', gap: 8, marginTop: 2 },
  tile: { flex: 1, height: 88, borderRadius: 16 },
  actions: { flexDirection: 'row', gap: 10 },
  action: { flex: 1, height: 76, borderRadius: 20 },
});
