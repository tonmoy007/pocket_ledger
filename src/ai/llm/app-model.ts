import { AppState } from 'react-native';

import { useSettingsStore } from '@/stores/settings-store';

import { expoModelFiles } from './expo-model-files';
import { readPhoneState } from './expo-phone-state';
import { llamaRnRuntime } from './llama-rn-runtime';
import { createModelAccess } from './model-access';
import { createModelSession, type ModelFiles, type ModelSession } from './model-session';
import type { ModelAccess } from '@/ai/helpers/run-helper';

let session: ModelSession | null = null;
let access: ModelAccess | null = null;

/** The one model session of the app: one model in memory at a time (docs/models.md rule 5). */
export function appModelSession(): ModelSession {
  if (session === null) {
    const created = createModelSession({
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

/** The model files adapter, for the leftover-copy line and free storage in Settings. */
export function appModelFiles(): ModelFiles {
  return expoModelFiles;
}

export function appModelAccess(): ModelAccess {
  if (access === null) access = createModelAccess(appModelSession(), () => useSettingsStore.getState().ai, readPhoneState);
  return access;
}
