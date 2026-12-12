import type { WordModel } from '@/domain/category/category-suggestion';
import type { TransactionType } from '@/domain/transaction/transaction';

import { manifestFor, type HelperId, type ToolId } from './manifests';

/**
 * What each tool takes and gives. Tools the app has not written yet take and give `unknown`; a
 * helper that names one is refused until it exists.
 */
export interface ToolSignatures {
  /** Ids of the active categories that fit the type. */
  readonly category_list: { readonly input: TransactionType; readonly output: readonly string[] };
  /** Names of the active categories that fit the type, for the model path's numbered list. */
  readonly category_names: { readonly input: TransactionType; readonly output: readonly { readonly id: string; readonly name: string }[] };
  /** How this payee's earlier entries were filed. */
  readonly payee_history: { readonly input: { readonly merchantKey: string; readonly type: TransactionType }; readonly output: readonly { readonly categoryId: string; readonly count: number }[] };
  /** The word model trained on the user's own confirmed entries of this type. */
  readonly word_model: { readonly input: TransactionType; readonly output: WordModel };
}

type Signature<K extends ToolId> = K extends keyof ToolSignatures ? ToolSignatures[K] : { readonly input: unknown; readonly output: unknown };
export type ToolInput<K extends ToolId> = Signature<K>['input'];
export type ToolOutput<K extends ToolId> = Signature<K>['output'];

/**
 * The tool gateway (D-125): a helper gets a reader bound to its manifest. A tool it does not list,
 * or one the app has not provided, is refused before anything runs. Tools are narrow, fixed reads
 * written by the app; there is no tool that writes, sums money, runs SQL or reaches the network.
 */
export class ToolNotAllowedError extends Error {
  constructor(
    readonly helperId: HelperId,
    readonly toolId: string,
  ) {
    super(`Helper ${helperId} may not read ${toolId}`);
    this.name = 'ToolNotAllowedError';
  }
}

export type ToolImplementations = { readonly [K in ToolId]?: (input: ToolInput<K>) => Promise<ToolOutput<K>> };

export interface HelperTools {
  read<K extends ToolId>(toolId: K, input: ToolInput<K>): Promise<ToolOutput<K>>;
}

export interface ToolGateway {
  forHelper(helperId: HelperId): HelperTools;
}

export function createToolGateway(tools: ToolImplementations): ToolGateway {
  return {
    forHelper(helperId) {
      const allowed = new Set<string>(manifestFor(helperId).reads);
      return {
        async read<K extends ToolId>(toolId: K, input: ToolInput<K>): Promise<ToolOutput<K>> {
          // Checked at run time too: a tool id can arrive from untyped code.
          if (!allowed.has(toolId)) throw new ToolNotAllowedError(helperId, toolId);
          const tool: ((value: ToolInput<K>) => Promise<ToolOutput<K>>) | undefined = tools[toolId];
          if (tool === undefined) throw new ToolNotAllowedError(helperId, toolId);
          return tool(input);
        },
      };
    },
  };
}
