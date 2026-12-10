import type { BackupSummary, LedgerSummary } from '@/db/backup';
import type { BackupErrorCode } from '@/db/errors';
import type { InspectResult, PickedFile } from '@/services/backup-service';

/**
 * The restore card as a small state machine, so the order SRS §16.4 asks for is enforced in one
 * place: pick a file, enter the passphrase, check the file, show what it holds next to what will be
 * replaced, confirm, then restore. Nothing is replaced before the `ready` step's confirmation.
 */
export type RestoreState =
  | { readonly step: 'idle' }
  | { readonly step: 'picked'; readonly file: PickedFile; readonly error: BackupErrorCode | 'generic' | null }
  | { readonly step: 'checking'; readonly file: PickedFile }
  | { readonly step: 'ready'; readonly file: PickedFile; readonly backup: BackupSummary; readonly current: LedgerSummary }
  | { readonly step: 'restoring'; readonly file: PickedFile; readonly backup: BackupSummary; readonly current: LedgerSummary }
  | { readonly step: 'done'; readonly backup: BackupSummary }
  | { readonly step: 'failed'; readonly error: BackupErrorCode | 'generic' };

export type RestoreEvent =
  | { readonly type: 'picked'; readonly file: PickedFile }
  | { readonly type: 'pick_failed'; readonly error: BackupErrorCode | 'generic' }
  | { readonly type: 'check' }
  | { readonly type: 'checked'; readonly result: InspectResult }
  | { readonly type: 'check_failed'; readonly error: BackupErrorCode | 'generic' }
  | { readonly type: 'confirm' }
  | { readonly type: 'restored'; readonly backup: BackupSummary }
  | { readonly type: 'restore_failed'; readonly error: BackupErrorCode | 'generic' }
  | { readonly type: 'reset' };

export const INITIAL_RESTORE: RestoreState = { step: 'idle' };

/** Events that do not fit the current step are ignored, so a double tap cannot skip a step. */
export function restoreReducer(state: RestoreState, event: RestoreEvent): RestoreState {
  switch (event.type) {
    case 'picked':
      return state.step === 'checking' || state.step === 'restoring' ? state : { step: 'picked', file: event.file, error: null };
    case 'pick_failed':
      return state.step === 'checking' || state.step === 'restoring' ? state : { step: 'failed', error: event.error };
    case 'check':
      return state.step === 'picked' ? { step: 'checking', file: state.file } : state;
    case 'checked':
      return state.step === 'checking'
        ? { step: 'ready', file: state.file, backup: event.result.backup, current: event.result.current }
        : state;
    case 'check_failed':
      return state.step === 'checking' ? { step: 'picked', file: state.file, error: event.error } : state;
    case 'confirm':
      return state.step === 'ready' ? { ...state, step: 'restoring' } : state;
    case 'restored':
      return state.step === 'restoring' ? { step: 'done', backup: event.backup } : state;
    case 'restore_failed':
      return state.step === 'restoring' ? { step: 'failed', error: event.error } : state;
    case 'reset':
      return state.step === 'checking' || state.step === 'restoring' ? state : INITIAL_RESTORE;
    default: {
      const exhaustive: never = event;
      return exhaustive;
    }
  }
}

/** The file being handled, so the screen can delete its private copy when the user walks away. */
export function pickedFileOf(state: RestoreState): PickedFile | null {
  return 'file' in state ? state.file : null;
}
