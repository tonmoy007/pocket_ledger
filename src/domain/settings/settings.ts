import { z } from 'zod';

export const languageSchema = z.enum(['en', 'bn']);
export const themeModeSchema = z.enum(['system', 'light', 'dark']);

export type Language = z.infer<typeof languageSchema>;
export type ThemeMode = z.infer<typeof themeModeSchema>;

export interface AppSettings {
  readonly language: Language;
  readonly themeMode: ThemeMode;
}

export const SETTING_SCHEMAS = {
  language: languageSchema,
  themeMode: themeModeSchema,
} as const satisfies { [K in keyof AppSettings]: z.ZodType<AppSettings[K]> };

export type SettingKey = keyof typeof SETTING_SCHEMAS;

export function isSettingKey(key: string): key is SettingKey {
  return Object.prototype.hasOwnProperty.call(SETTING_SCHEMAS, key);
}

/**
 * Merges stored values over defaults. Stored values are untrusted: anything that
 * fails validation falls back to the default for that key.
 */
export function resolveSettings(stored: Readonly<Record<string, unknown>>, defaults: AppSettings): AppSettings {
  const language = languageSchema.safeParse(stored.language);
  const themeMode = themeModeSchema.safeParse(stored.themeMode);
  return {
    language: language.success ? language.data : defaults.language,
    themeMode: themeMode.success ? themeMode.data : defaults.themeMode,
  };
}
