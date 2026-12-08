import { useColorScheme } from 'react-native';
import { DarkTheme, DefaultTheme, type Theme as NavigationTheme } from 'expo-router';
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

import type { ThemeMode } from '@/domain/settings/settings';
import { useSettingsStore } from '@/stores/settings-store';

export const lightTheme: MD3Theme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: '#0F766E',
    onPrimary: '#FFFFFF',
    primaryContainer: '#C7F0EA',
    onPrimaryContainer: '#00201D',
    secondary: '#4A635F',
    secondaryContainer: '#CCE8E2',
    onSecondaryContainer: '#05201C',
  },
};

export const darkTheme: MD3Theme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: '#5EDBC9',
    onPrimary: '#003731',
    primaryContainer: '#005048',
    onPrimaryContainer: '#C7F0EA',
    secondary: '#B1CCC6',
    secondaryContainer: '#334B47',
    onSecondaryContainer: '#CCE8E2',
  },
};

function toNavigationTheme(paper: MD3Theme, base: NavigationTheme): NavigationTheme {
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: paper.colors.primary,
      background: paper.colors.background,
      card: paper.colors.surface,
      text: paper.colors.onSurface,
      border: paper.colors.outlineVariant,
      notification: paper.colors.error,
    },
  };
}

const lightNavigationTheme = toNavigationTheme(lightTheme, DefaultTheme);
const darkNavigationTheme = toNavigationTheme(darkTheme, DarkTheme);

export function resolveIsDark(mode: ThemeMode, systemScheme: string | null | undefined): boolean {
  return mode === 'dark' || (mode === 'system' && systemScheme === 'dark');
}

export function useAppTheme(): { paperTheme: MD3Theme; navigationTheme: NavigationTheme; isDark: boolean } {
  const mode = useSettingsStore((state) => state.themeMode);
  const isDark = resolveIsDark(mode, useColorScheme());
  return isDark
    ? { paperTheme: darkTheme, navigationTheme: darkNavigationTheme, isDark }
    : { paperTheme: lightTheme, navigationTheme: lightNavigationTheme, isDark };
}
