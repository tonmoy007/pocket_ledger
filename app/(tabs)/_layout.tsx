import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import type { ColorValue } from 'react-native';
import { IconButton, useTheme } from 'react-native-paper';

import { useTranslation } from '@/localization/i18n';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

function tabIcon(name: IconName) {
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return (
      <MaterialCommunityIcons name={name} color={typeof color === 'string' ? color : undefined} size={size} />
    );
  };
}

export default function TabLayout() {
  const { t } = useTranslation();
  const theme = useTheme();
  const router = useRouter();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        tabBarStyle: { backgroundColor: theme.colors.surface },
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.onSurface,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: t('tabs.home'),
          headerTitle: t('app.name'),
          tabBarIcon: tabIcon('home-variant'),
          tabBarButtonTestID: 'tab-home',
          headerRight: () => (
            <IconButton
              icon="cog"
              testID="home-open-settings"
              accessibilityLabel={t('home.openSettings')}
              onPress={() => router.push('/settings')}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="transactions"
        options={{
          title: t('tabs.transactions'),
          tabBarIcon: tabIcon('format-list-bulleted'),
          tabBarButtonTestID: 'tab-transactions',
        }}
      />
      <Tabs.Screen
        name="voice"
        options={{ title: t('tabs.voice'), tabBarIcon: tabIcon('microphone'), tabBarButtonTestID: 'tab-voice' }}
      />
      <Tabs.Screen
        name="scan"
        options={{ title: t('tabs.scan'), tabBarIcon: tabIcon('line-scan'), tabBarButtonTestID: 'tab-scan' }}
      />
      <Tabs.Screen
        name="reports"
        options={{ title: t('tabs.reports'), tabBarIcon: tabIcon('chart-donut'), tabBarButtonTestID: 'tab-reports' }}
      />
    </Tabs>
  );
}
