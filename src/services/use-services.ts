import { useMemo } from 'react';

import { useDatabase } from '@/db/database-provider';
import { createSettingsRepository } from '@/db/repositories/settings-repository';

import { createSettingsService, type SettingsService } from './settings-service';

export function useSettingsService(): SettingsService {
  const { executor } = useDatabase();
  return useMemo(() => createSettingsService(createSettingsRepository(executor)), [executor]);
}
