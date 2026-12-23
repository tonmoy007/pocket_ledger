import { parseQuickAddLink } from '@/domain/widgets/widget-link';
import { useCaptureStore } from '@/stores/capture-store';

/**
 * Links from outside the app. A quick-add link opens the keypad sheet over whatever is on screen, so
 * a half-typed entry under it stays as it was; when the app was closed, it opens over Home. Every
 * other link goes to its route as usual.
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  const link = parseQuickAddLink(path);
  if (link === null) return path;
  const { openQuickAdd, openQuickAddPreset } = useCaptureStore.getState();
  if (link.presetId === undefined) openQuickAdd(link.type);
  else openQuickAddPreset(link.presetId, link.type);
  return initial ? '/' : null;
}
