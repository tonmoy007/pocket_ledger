import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { useTheme } from 'react-native-paper';

import { Toaster } from '@/components/toaster';
import { UndoToast } from '@/features/transactions/undo-snackbar';
import { CaptureSheet } from '@/features/capture/capture-sheet';
import { QuickAddSheet } from '@/features/capture/quick-add-sheet';
import { PillTabBar } from '@/features/navigation/pill-tab-bar';
import { useTranslation } from '@/localization/i18n';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

function tabIcon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return (
      <MaterialCommunityIcons name={name} color={typeof color === 'string' ? color : undefined} size={size} />
    );
  };
}

/** Height of the pill bar above the safe area, so the toast sits just above it. */
const BAR_HEIGHT = 72;

/**
 * The main tabs. The bar (PillTabBar) shows Home, Entries, Reports and Plan with a separate +
 * that opens the Capture sheet; Voice and Scan are still routes here, opened from Capture.
 */
export default function TabLayout() {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <>
      <Tabs
        tabBar={(props) => <PillTabBar {...props} />}
        screenOptions={{
          tabBarActiveTintColor: theme.colors.primary,
          tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
          headerStyle: { backgroundColor: theme.colors.background },
          headerShadowVisible: false,
          headerTintColor: theme.colors.onSurface,
        }}>
        <Tabs.Screen name="index" options={{ title: t('tabs.home'), headerShown: false, tabBarIcon: tabIcon('home-variant') }} />
        <Tabs.Screen name="transactions" options={{ title: t('tabs.transactions'), tabBarIcon: tabIcon('format-list-bulleted') }} />
        <Tabs.Screen name="voice" options={{ title: t('tabs.voice'), tabBarIcon: tabIcon('microphone') }} />
        <Tabs.Screen name="scan" options={{ title: t('tabs.scan'), tabBarIcon: tabIcon('line-scan') }} />
        <Tabs.Screen name="reports" options={{ title: t('tabs.reports'), tabBarIcon: tabIcon('chart-donut') }} />
        <Tabs.Screen name="plan" options={{ title: t('tabs.plan'), tabBarIcon: tabIcon('calendar-month-outline') }} />
      </Tabs>
      <CaptureSheet />
      <QuickAddSheet />
      <Toaster bottomOffset={BAR_HEIGHT} />
      <UndoToast />
    </>
  );
}
