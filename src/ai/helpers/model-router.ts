import { helperSwitch, isHelperOn, type AiSettings } from '@/domain/ai/ai-settings';

import { manifestFor, type HelperId } from './manifests';

/**
 * The model router (D-127). It decides per call whether a helper runs at all and which path it
 * takes. No model provider exists yet (D-139), so it never answers `model`; the reason says why.
 */
export type RouteReason = 'helpers_off' | 'helper_off' | 'not_built' | 'rules_only' | 'bangla' | 'no_model';

export type Route = { readonly path: 'skip'; readonly reason: RouteReason } | { readonly path: 'rules'; readonly reason: RouteReason };

export interface RouteRequest {
  readonly helperId: HelperId;
  readonly settings: AiSettings;
  /** The input's script, when the helper reads typed or printed words. */
  readonly script: 'latin' | 'bangla' | 'none';
}

export function route({ helperId, settings, script }: RouteRequest): Route {
  if (!settings.helpersOn) return { path: 'skip', reason: 'helpers_off' };
  if (!isHelperOn(settings, helperId)) return { path: 'skip', reason: 'helper_off' };
  if (manifestFor(helperId).status === 'later') return { path: 'skip', reason: 'not_built' };
  if (helperSwitch(settings, helperId).mode === 'rules_only') return { path: 'rules', reason: 'rules_only' };
  if (script === 'bangla') return { path: 'rules', reason: 'bangla' };
  return { path: 'rules', reason: 'no_model' };
}

/** Which script a piece of text is in, for the router. */
export function scriptOf(text: string): RouteRequest['script'] {
  if (/[ঀ-৿]/.test(text)) return 'bangla';
  return /[a-z]/i.test(text) ? 'latin' : 'none';
}
