import type { SettingsRepository } from '@/db/repositories/settings-repository';
import { resolveSettings, type AppSettings, type Language, type ThemeMode } from '@/domain/settings/settings';
import { getDeviceLanguage } from '@/localization/device-language';
import { useSettingsStore } from '@/stores/settings-store';

export interface SettingsService {
  load(): Promise<AppSettings>;
  setLanguage(language: Language): Promise<void>;
  setThemeMode(themeMode: ThemeMode): Promise<void>;
  setDeleteReceiptImagesAfterSave(enabled: boolean): Promise<void>;
}

type SettingsStoreApi = Pick<typeof useSettingsStore, 'getState'>;

export function createSettingsService(
  repository: SettingsRepository,
  store: SettingsStoreApi = useSettingsStore,
): SettingsService {
  return {
    async load() {
      const stored = await repository.readAll();
      const settings = resolveSettings(stored, {
        language: getDeviceLanguage(),
        themeMode: 'system',
        deleteReceiptImagesAfterSave: false,
      });
      store.getState().hydrate(settings);
      return settings;
    },
    // Persist first; the UI only reflects the change after the write succeeds.
    async setLanguage(language) {
      await repository.write('language', language);
      store.getState().apply({ language });
    },
    async setThemeMode(themeMode) {
      await repository.write('themeMode', themeMode);
      store.getState().apply({ themeMode });
    },
    async setDeleteReceiptImagesAfterSave(enabled) {
      await repository.write('deleteReceiptImagesAfterSave', enabled);
      store.getState().apply({ deleteReceiptImagesAfterSave: enabled });
    },
  };
}
