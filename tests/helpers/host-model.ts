import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

import { MODEL_CONTEXT_TOKENS } from '@/ai/models/imported-model';
import type { CompletionRequest } from '@/ai/llm/local-language-model';

import type { Ask } from './helper-eval';

/**
 * A GGUF model on this computer, through `scripts/eval/llama-eval` (the llama.cpp that llama.rn
 * ships, CPU only, same chat template, grammar and greedy decoding as the phone). Built with
 * `npm run eval:build`; the default model comes from `scripts/fetch-eval-model.sh`. Test-only: the
 * app ships no model (D-179) and never runs this.
 */
/** The model the D-174 and D-175 figures were measured with. */
export const EVAL_DEFAULT_MODEL_FILE = 'Qwen3.5-0.8B-Q4_0.gguf';
export const HOST_BINARY = path.join(__dirname, '../../node_modules/.cache/llama-eval/llama-eval');
// EVAL_MODEL_FILE names another GGUF in models/ to try a candidate model against the same sets.
export const HOST_MODEL = path.join(__dirname, '../../models', process.env.EVAL_MODEL_FILE ?? EVAL_DEFAULT_MODEL_FILE);

export function hostModelReady(): boolean {
  return existsSync(HOST_BINARY) && existsSync(HOST_MODEL);
}

export interface HostModel {
  readonly ask: Ask;
  /** Milliseconds of every answer, in order. */
  readonly timings: number[];
  close(): Promise<void>;
}

interface HostAnswer {
  readonly ok: boolean;
  readonly text: string;
  readonly ms: number;
}

export function startHostModel(): HostModel {
  const child: ChildProcessWithoutNullStreams = spawn(HOST_BINARY, [HOST_MODEL, String(MODEL_CONTEXT_TOKENS)], { stdio: 'pipe' });
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const timings: number[] = [];
  let queue: Promise<unknown> = Promise.resolve();

  const ask: Ask = (request: CompletionRequest) => {
    const run = queue.then(async () => {
      child.stdin.write(`${JSON.stringify({ system: request.system, user: request.user, schema: request.jsonSchema, max_tokens: request.maxTokens })}\n`);
      const next = await lines.next();
      if (next.done === true) throw new Error('llama-eval stopped');
      const answer = JSON.parse(next.value) as HostAnswer;
      timings.push(answer.ms);
      return answer.ok ? answer.text : null;
    });
    queue = run.catch(() => undefined);
    return run;
  };

  return {
    ask,
    timings,
    close: () =>
      new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        child.stdin.end();
      }),
  };
}
