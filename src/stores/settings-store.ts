import { create } from 'zustand';

import type { AppSettings } from '@/domain/settings/settings';
import { getDeviceLanguage } from '@/localization/device-language';

interface SettingsState extends AppSettings {
  readonly hydrated: boolean;
  hydrate(settings: AppSettings): void;
  apply(patch: Partial<AppSettings>): void;
}

/**
 * UI-facing settings state. Persistence is owned by the settings service, which
 * writes to SQLite first and only then updates this store.
 */
export const useSettingsStore = create<SettingsState>()((set) => ({
  language: getDeviceLanguage(),
  themeMode: 'system',
  deleteReceiptImagesAfterSave: false,
  hydrated: false,
  hydrate: (settings) => set({ ...settings, hydrated: true }),
  apply: (patch) => set(patch),
}));
