import { AppState } from 'react-native';

import { BUNDLED_MODEL } from '@/ai/models/catalog';
import { useSettingsStore } from '@/stores/settings-store';

import { expoModelFiles } from './expo-model-files';
import { readPhoneState } from './expo-phone-state';
import { llamaRnRuntime } from './llama-rn-runtime';
import { createModelAccess } from './model-access';
import { createModelSession, type ModelSession } from './model-session';
import type { ModelAccess } from '@/ai/helpers/run-helper';

let session: ModelSession | null = null;
let access: ModelAccess | null = null;

/** The one model session of the app: one model in memory at a time (docs/models.md rule 5). */
export function appModelSession(): ModelSession {
  if (session === null) {
    const created = createModelSession({
      model: BUNDLED_MODEL,
      files: expoModelFiles,
      runtime: llamaRnRuntime,
      now: () => Date.now(),
      setTimer: (run, ms) => setTimeout(run, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
    // No model work in the background: unload as soon as the app leaves the screen.
    AppState.addEventListener('change', (state) => {
      if (state !== 'active') void created.unload();
    });
    session = created;
  }
  return session;
}

export function appModelAccess(): ModelAccess {
  if (access === null) access = createModelAccess(appModelSession(), () => useSettingsStore.getState().ai, readPhoneState);
  return access;
}
