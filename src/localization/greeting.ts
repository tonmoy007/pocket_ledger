import type { TranslationKey } from './i18n';

/** Home's greeting for a local hour (0–23). */
export function greetingKey(hour: number): TranslationKey {
  if (hour >= 5 && hour < 12) return 'home.greeting.morning';
  if (hour >= 12 && hour < 17) return 'home.greeting.afternoon';
  if (hour >= 17 && hour < 22) return 'home.greeting.evening';
  return 'home.greeting.night';
}
