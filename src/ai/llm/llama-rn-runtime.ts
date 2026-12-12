import { initLlama } from 'llama.rn';

import type { LoadedModel, ModelRuntime } from './local-language-model';

/**
 * llama.rn adapter (docs/models.md). CPU only: no GPU or NPU layers (the OpenCL and Hexagon
 * libraries are left out by the config plugin). Thinking is off and sampling is greedy, so one
 * call returns a few tokens of JSON held to the schema. This code logs nothing; llama.rn itself is
 * built from source with `patches/llama.rn+0.13.0.patch`, which stops its native layer writing
 * prompt token ids and other INFO lines to logcat (D-173).
 *
 * D-172: weights stay memory-mapped and are not repacked (`no_extra_bufts`). Repacking doubled the
 * weights in memory on the OnePlus 8T (PSS 1.44 GB against 0.87 GB) for an answer about 0.5 s faster.
 */
export const llamaRnRuntime: ModelRuntime = {
  async load(path, contextTokens) {
    const context = await initLlama({
      model: path,
      n_ctx: contextTokens,
      n_batch: contextTokens,
      n_gpu_layers: 0,
      use_mlock: false,
      use_mmap: true,
      no_extra_bufts: true,
    });
    const loaded: LoadedModel = {
      async complete(request) {
        const result = await context.completion({
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
          n_predict: request.maxTokens,
          temperature: 0,
          enable_thinking: false,
          response_format: { type: 'json_schema', json_schema: { strict: true, schema: request.jsonSchema } },
        });
        return {
          text: result.content.length > 0 ? result.content : result.text,
          promptTokens: result.timings.prompt_n,
          outputTokens: result.timings.predicted_n,
          tokensPerSecond: result.timings.predicted_per_second,
        };
      },
      stop: () => context.stopCompletion(),
      release: () => context.release(),
    };
    return loaded;
  },
};
