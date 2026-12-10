import { BackupError, type BackupErrorCode } from '@/db/errors';
import type { TranslationKey } from '@/localization/i18n';

/** Typed error codes only: a driver message never reaches the screen (it could echo a path). */
export function backupErrorCode(error: unknown): BackupErrorCode | 'generic' {
  return error instanceof BackupError ? error.code : 'generic';
}

export function backupErrorKey(code: BackupErrorCode | 'generic'): TranslationKey {
  return `backup.error.${code}`;
}
