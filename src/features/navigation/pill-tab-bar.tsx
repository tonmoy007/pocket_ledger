import { useRouter } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';

import { PressableScale } from '@/features/dashboard/motion';
import { useTranslation, type TranslationKey } from '@/localization/i18n';
import { useCaptureStore } from '@/stores/capture-store';
import { useAppColors } from '@/theme/theme';

type IconName = ComponentProps<typeof Icon>['source'];

/** The tabs drawn in the bar, in order. Voice and Scan stay routes but are reached from Capture. */
export const BAR_TABS: readonly { readonly route: string; readonly icon: IconName; readonly label: TranslationKey; readonly testID: string }[] = [
  { route: 'index', icon: 'home-variant-outline', label: 'tabs.home', testID: 'tab-home' },
  { route: 'transactions', icon: 'format-list-bulleted', label: 'tabs.transactions', testID: 'tab-transactions' },
  { route: 'reports', icon: 'chart-donut', label: 'tabs.reports', testID: 'tab-reports' },
];

/**
 * A flat pill of tabs with the + button beside it (docs/ui-rules.md): Home, Entries, Reports and
 * Plan, which opens the Plan hub, then + for the Capture sheet. Outlined, no shadow. The active tab
 * is a filled pill, so it does not rely on colour alone.
 */
export function PillTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { t } = useTranslation();
  const colors = useAppColors();
  const router = useRouter();
  const openCapture = useCaptureStore((store) => store.openCapture);
  const focusedKey = state.routes[state.index]?.key;

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 10), backgroundColor: colors.background }]}>
      <View style={[styles.pill, { backgroundColor: colors.surface, borderColor: colors.outlineVariant }]} accessibilityRole="tablist">
        {BAR_TABS.map((tab) => {
          const route = state.routes.find((item) => item.name === tab.route);
          if (route === undefined || descriptors[route.key] === undefined) return null;
          const focused = route.key === focusedKey;
          const onPress = () => {
            const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
            if (!focused && !event.defaultPrevented) navigateToTab(route.key);
          };
          return (
            <PressableScale
              key={tab.route}
              style={[styles.tab, focused ? { backgroundColor: colors.secondaryContainer } : null]}
              accessibilityRole="tab"
              accessibilityState={{ selected: focused }}
              accessibilityLabel={t(tab.label)}
              testID={tab.testID}
              onPress={onPress}>
              <Icon source={tab.icon} size={22} color={focused ? colors.onSecondaryContainer : colors.onSurfaceVariant} />
              <Text variant="labelSmall" numberOfLines={1} style={{ color: focused ? colors.onSecondaryContainer : colors.onSurfaceVariant }}>
                {t(tab.label)}
              </Text>
            </PressableScale>
          );
        })}
        <PressableScale style={styles.tab} accessibilityRole="button" accessibilityLabel={t('tabs.plan')} testID="tab-plan" onPress={() => router.push('/plan')}>
          <Icon source="calendar-month-outline" size={22} color={colors.onSurfaceVariant} />
          <Text variant="labelSmall" numberOfLines={1} style={{ color: colors.onSurfaceVariant }}>
            {t('tabs.plan')}
          </Text>
        </PressableScale>
      </View>
      <View style={styles.plusCell}>
        <PressableScale
          style={[styles.plus, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
          accessibilityLabel={t('tabs.capture')}
          testID="tab-capture"
          onPress={openCapture}>
          <Icon source="plus" size={28} color={colors.onPrimary} />
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    paddingHorizontal: 6,
  },
  tab: {
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 2,
  },
  plusCell: {
    width: 64,
    height: 64,
  },
  plus: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
