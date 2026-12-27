import { darkTheme, lightTheme, type AppTheme } from './theme';

/**
 * The theme's colours for the iPhone home screen widgets, which are drawn outside the app and read
 * neither Paper nor the app's own dark mode setting. Android keeps the same colours in
 * `modules/pocket-widgets/android/src/main/res/values*`; `tests/unit/ios-widgets.test.ts` compares them.
 */
export interface WidgetPalette {
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly primary: string;
  readonly onPrimary: string;
  readonly tonal: string;
  readonly onTonal: string;
  readonly success: string;
  readonly warning: string;
  readonly danger: string;
  /** The bar without income: it is empty, so only its track shows. */
  readonly empty: string;
}

/** Paper's own colours are written `rgba(28, 27, 31, 1)`; the widgets get one notation. */
function hex(color: string): string {
  const channels = /^rgba?\((\d+), (\d+), (\d+)/.exec(color);
  if (channels === null) return color;
  return `#${channels
    .slice(1, 4)
    .map((channel) => Number(channel).toString(16).padStart(2, '0'))
    .join('')}`.toUpperCase();
}

function widgetPalette({ colors }: AppTheme, surface: string): WidgetPalette {
  return {
    surface,
    text: hex(colors.onSurface),
    muted: hex(colors.onSurfaceVariant),
    primary: colors.primary,
    onPrimary: colors.onPrimary,
    tonal: colors.secondaryContainer,
    onTonal: colors.onSecondaryContainer,
    success: colors.income,
    warning: colors.pending,
    danger: colors.expense,
    empty: hex(colors.outlineVariant),
  };
}

export const WIDGET_PALETTES = { light: widgetPalette(lightTheme, '#FFFFFF'), dark: widgetPalette(darkTheme, '#1F1E22') } as const;
export type WidgetPalettes = typeof WIDGET_PALETTES;
