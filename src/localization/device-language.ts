import { getLocales } from 'expo-localization';

import type { Language } from '@/domain/settings/settings';

export function getDeviceLanguage(): Language {
  const [primary] = getLocales();
  return primary.languageCode === 'bn' ? 'bn' : 'en';
}
