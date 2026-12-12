import type { ModelAccess } from '@/ai/helpers/run-helper';
import { isModelOn, type AiSettings } from '@/domain/ai/ai-settings';

import { governor, type PhoneState } from './governor';
import type { ModelSession } from './model-session';

/**
 * Joins the user's switch (D-161), the session and the governor (D-131) into what helpers see.
 * `ready` only when the model is on and the governor allows it; a model that is still loading
 * answers null in `complete`, so that call takes rules while the load finishes. Helpers ask for
 * availability only once their route would use the model (run-helper), so asking also starts the load.
 */
export function createModelAccess(session: ModelSession, settings: () => AiSettings, phone: () => Promise<PhoneState>): ModelAccess {
  return {
    async availability() {
      const ai = settings();
      if (!isModelOn(ai) || ai.model?.modelId !== session.model.id) return 'off';
      const status = session.status();
      // A load that failed stays off until the user checks again (Settings), instead of retrying on every entry.
      if (status === 'not_in_build' || status === 'not_copied' || status === 'copying' || status === 'failed') return 'off';
      const verdict = governor(await phone(), { batteryCutoff: ai.batteryCutoff, minRamBytes: session.model.minRamBytes });
      if (!verdict.allowed) return 'blocked';
      // The screen that may need it is open: start loading if it is not loaded (docs/models.md rule 4).
      session.warm();
      return 'ready';
    },
    complete: (request, budgetMs) => session.complete(request, budgetMs),
  };
}
