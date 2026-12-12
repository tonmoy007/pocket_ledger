import { useColorScheme } from 'react-native';
import { DarkTheme, DefaultTheme, type Theme as NavigationTheme } from 'expo-router';
import { MD3DarkTheme, MD3LightTheme, useTheme, type MD3Theme } from 'react-native-paper';

import type { ThemeMode } from '@/domain/settings/settings';
import { useSettingsStore } from '@/stores/settings-store';

/**
 * Money colours (docs/ui-rules.md §2). Emerald is only for income and under-budget, coral/rose only
 * for expenses and over-budget, amber only for uncategorized entries and receipts waiting for
 * review. Each comes with an `on…` colour and a soft container for tonal fills. Never the only
 * signal: a sign, a word or an icon always says the same thing.
 */
export interface LedgerColors {
  readonly income: string;
  readonly onIncome: string;
  readonly incomeContainer: string;
  readonly onIncomeContainer: string;
  readonly expense: string;
  readonly onExpense: string;
  readonly expenseContainer: string;
  readonly onExpenseContainer: string;
  readonly pending: string;
  readonly onPending: string;
  readonly pendingContainer: string;
  readonly onPendingContainer: string;
}

/** The Paper theme with the money colours. Read it with `useAppColors()` or `useTheme<AppTheme>()`. */
export type AppTheme = MD3Theme & { readonly colors: MD3Theme['colors'] & LedgerColors };

const lightLedger: LedgerColors = {
  income: '#0B7A55',
  onIncome: '#FFFFFF',
  incomeContainer: '#D6F2E4',
  onIncomeContainer: '#064A33',
  expense: '#C2364F',
  onExpense: '#FFFFFF',
  expenseContainer: '#FBE3E7',
  onExpenseContainer: '#7A1A2C',
  pending: '#9A6200',
  onPending: '#FFFFFF',
  pendingContainer: '#FCEFD6',
  onPendingContainer: '#5C3A00',
};

const darkLedger: LedgerColors = {
  income: '#6EDDAE',
  onIncome: '#00391F',
  incomeContainer: '#0F4A33',
  onIncomeContainer: '#C4F3DC',
  expense: '#FF9AA9',
  onExpense: '#5E0A1C',
  expenseContainer: '#6B1D2C',
  onExpenseContainer: '#FFD9DF',
  pending: '#F3C26B',
  onPending: '#432C00',
  pendingContainer: '#5A4000',
  onPendingContainer: '#FFE3B0',
};

export const lightTheme: AppTheme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    ...lightLedger,
    primary: '#0F766E',
    onPrimary: '#FFFFFF',
    primaryContainer: '#C7F0EA',
    onPrimaryContainer: '#00201D',
    // Paper's default inverse primary is purple; the brand's teal belongs on inverse surfaces too.
    inversePrimary: '#5EDBC9',
    secondary: '#4A635F',
    secondaryContainer: '#CCE8E2',
    onSecondaryContainer: '#05201C',
  },
};

export const darkTheme: AppTheme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    ...darkLedger,
    primary: '#5EDBC9',
    onPrimary: '#003731',
    primaryContainer: '#005048',
    onPrimaryContainer: '#C7F0EA',
    inversePrimary: '#0F766E',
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

/**
 * Colours for a featured block (Home's hero card, the voice card in Capture). In the light theme
 * it is the dark inverse slab of the design. In the dark theme a bright inverse block glares, so
 * it is a raised dark surface with the theme's own text and money colours instead.
 */
export type FeatureColors = {
  readonly surface: string;
  readonly onSurface: string;
  readonly income: string;
  readonly expense: string;
  readonly action: string;
  readonly onAction: string;
};

export function featureColors(theme: AppTheme): FeatureColors {
  const colors = theme.colors;
  if (theme.dark) {
    return {
      surface: colors.elevation.level3,
      onSurface: colors.onSurface,
      income: colors.income,
      expense: colors.expense,
      action: colors.primary,
      onAction: colors.onPrimary,
    };
  }
  return {
    surface: colors.inverseSurface,
    onSurface: colors.inverseOnSurface,
    income: darkTheme.colors.income,
    expense: darkTheme.colors.expense,
    action: colors.inversePrimary,
    onAction: colors.inverseSurface,
  };
}

/**
 * Colours for Home's "Money tide" card (D-176). A deep teal gradient in the brand's hue, with two
 * slow waves of the same hue and a faint background pattern on it. Text and money colours are
 * checked at 4.5:1 against the lightest spot (the top stop under both waves) in
 * tests/unit/redesign-theme.test.ts, so keep the opacities and colours together.
 */
export type TideColors = FeatureColors & {
  /** Gradient stops, top to bottom. */
  readonly top: string;
  readonly bottom: string;
  /** One hue for both waves, each layer at its own opacity. */
  readonly wave: string;
  readonly waveBackOpacity: number;
  readonly waveFrontOpacity: number;
  /** The background pattern's stroke, at `motifOpacity`. */
  readonly motif: string;
  readonly motifOpacity: number;
  /** Fill for the tiles and pills on the card (dark, so light text keeps its contrast). */
  readonly tile: string;
  readonly tileOpacity: number;
};

export function tideColors(theme: AppTheme): TideColors {
  if (theme.dark) {
    const colors = theme.colors;
    return {
      top: '#123B37',
      bottom: '#0A2421',
      wave: colors.primary,
      waveBackOpacity: 0.06,
      waveFrontOpacity: 0.09,
      motif: colors.onSurface,
      motifOpacity: 0.06,
      tile: '#000000',
      tileOpacity: 0.14,
      surface: '#0A2421',
      onSurface: colors.onSurface,
      income: colors.income,
      expense: colors.expense,
      action: colors.primary,
      onAction: colors.onPrimary,
    };
  }
  return {
    top: '#0B5650',
    bottom: '#073A36',
    wave: '#C7F0EA',
    waveBackOpacity: 0.07,
    waveFrontOpacity: 0.1,
    motif: '#F2FBF9',
    motifOpacity: 0.07,
    tile: '#000000',
    tileOpacity: 0.14,
    surface: '#073A36',
    onSurface: '#F2FBF9',
    income: '#A6F2D0',
    expense: '#FFCCD4',
    action: '#C7F0EA',
    onAction: '#073A36',
  };
}

/** Money and error colours for text on the inverse surface (toasts), taken from the other scheme. */
export function inverseAccents(theme: AppTheme): { readonly income: string; readonly expense: string; readonly error: string } {
  const other = theme.dark ? lightTheme.colors : darkTheme.colors;
  return { income: other.income, expense: other.expense, error: other.error };
}

/** The current theme with the money colours, for screens and components. */
export function useAppColors(): AppTheme['colors'] {
  return useTheme<AppTheme>().colors;
}

export function useAppTheme(): { paperTheme: AppTheme; navigationTheme: NavigationTheme; isDark: boolean } {
  const mode = useSettingsStore((state) => state.themeMode);
  const isDark = resolveIsDark(mode, useColorScheme());
  return isDark
    ? { paperTheme: darkTheme, navigationTheme: darkNavigationTheme, isDark }
    : { paperTheme: lightTheme, navigationTheme: lightNavigationTheme, isDark };
}
