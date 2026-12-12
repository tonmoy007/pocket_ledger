/**
 * The local language model port (docs/models.md). One short call per user action: a fixed
 * instruction, a few supplied lines, and output held to a JSON schema. Callers validate the
 * answer with Zod; nothing here writes data. Prompts and answers are never logged or stored.
 */
export interface CompletionRequest {
  readonly system: string;
  readonly user: string;
  /** JSON schema the output is constrained to (turned into a grammar by the runtime). */
  readonly jsonSchema: Readonly<Record<string, unknown>>;
  /** D-58: at most 16. */
  readonly maxTokens: number;
}

export interface CompletionResult {
  readonly text: string;
  readonly promptTokens: number;
  readonly outputTokens: number;
  readonly tokensPerSecond: number;
}

export interface LoadedModel {
  complete(request: CompletionRequest): Promise<CompletionResult>;
  /** Stops a running completion; the pending call then resolves or rejects. */
  stop(): Promise<void>;
  release(): Promise<void>;
}

/** Opens a model file. The llama.rn adapter in the app, a fake in tests. */
export interface ModelRuntime {
  load(path: string, contextTokens: number): Promise<LoadedModel>;
}

/** D-58 limits, enforced before a call goes out. */
export const MAX_OUTPUT_TOKENS = 16;
/** Rough guard on prompt length: about 4 characters per token for English text. */
export const MAX_PROMPT_CHARS = 150 * 4;

export function withinPromptBudget(request: CompletionRequest): boolean {
  return request.system.length + request.user.length <= MAX_PROMPT_CHARS && request.maxTokens <= MAX_OUTPUT_TOKENS;
}
