import { helperSwitch, isHelperOn, type AiSettings } from '@/domain/ai/ai-settings';

import { manifestFor, type HelperId } from './manifests';

/**
 * The model router (D-127). It decides per call whether a helper runs at all and which path it
 * takes. The model path needs all of: the helper has one, the user left it on "Model when ready",
 * the input is English or Latin text (Bangla always takes rules, D-40), the user turned the
 * on-device model on (D-161), and the governor allows it now (D-131).
 */
export type RouteReason =
  | 'helpers_off'
  | 'helper_off'
  | 'not_built'
  | 'rules_only'
  | 'bangla'
  | 'no_model'
  | 'no_model_path'
  | 'governor'
  | 'model';

export type Route =
  | { readonly path: 'skip'; readonly reason: RouteReason }
  | { readonly path: 'rules'; readonly reason: RouteReason }
  | { readonly path: 'model'; readonly reason: 'model' };

/** Whether the model may be asked right now: `off` (switched off or not copied), `blocked` (governor). */
export type ModelAvailability = 'ready' | 'off' | 'blocked';

export interface RouteRequest {
  readonly helperId: HelperId;
  readonly settings: AiSettings;
  /** The input's script, when the helper reads typed or printed words. */
  readonly script: 'latin' | 'bangla' | 'none';
  readonly hasModelPath?: boolean;
  readonly model?: ModelAvailability;
}

export function route({ helperId, settings, script, hasModelPath = false, model = 'off' }: RouteRequest): Route {
  if (!settings.helpersOn) return { path: 'skip', reason: 'helpers_off' };
  if (!isHelperOn(settings, helperId)) return { path: 'skip', reason: 'helper_off' };
  if (manifestFor(helperId).status === 'later') return { path: 'skip', reason: 'not_built' };
  if (helperSwitch(settings, helperId).mode === 'rules_only') return { path: 'rules', reason: 'rules_only' };
  if (script === 'bangla') return { path: 'rules', reason: 'bangla' };
  if (!hasModelPath) return { path: 'rules', reason: 'no_model_path' };
  if (model === 'off') return { path: 'rules', reason: 'no_model' };
  if (model === 'blocked') return { path: 'rules', reason: 'governor' };
  return { path: 'model', reason: 'model' };
}

/** Which script a piece of text is in, for the router. */
export function scriptOf(text: string): RouteRequest['script'] {
  if (/[ঀ-৿]/.test(text)) return 'bangla';
  return /[a-z]/i.test(text) ? 'latin' : 'none';
}
