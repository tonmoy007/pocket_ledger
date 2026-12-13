import { z } from 'zod';

import type { GgufInfo } from './gguf';

/**
 * A model the user imported from a GGUF file on the phone (D-178). No model ships with the app
 * any more (D-179). One imported model at a time (docs/models.md rule 5): importing another
 * replaces it. The record sits next to the copy in private storage (`models/model.json`), is read
 * back through this schema, and is dropped when it does not match its file.
 */
const MB = 1024 * 1024;
const GB = 1024 * MB;

/** Context the app opens a model with: one short call (D-58: ≤ 150 prompt tokens, ≤ 16 out). */
export const MODEL_CONTEXT_TOKENS = 512;

/** D-58: installed LLMs need 6 GB of RAM by default; phones sold as 6 GB report about 5.5 GB. */
export const MIN_RAM_FLOOR_BYTES = 6 * GB - 512 * MB;
/** The rest of the phone needs room too: a model may use at most a third of its memory. */
export const RAM_SHARE = 3;
/**
 * Runtime memory on top of the mapped weights and the KV cache: compute buffers, the tokenizer
 * and llama.rn itself. Calibrated on the OnePlus 8T (D-172): Qwen3.5 0.8B Q4_0, a 537 MB file,
 * added 0.70 to 0.72 GB of PSS when loaded.
 */
export const RUNTIME_OVERHEAD_BYTES = 160 * MB;
/** Free storage left over after the copy, so the phone is never filled to the brim. */
export const SPARE_STORAGE_BYTES = 300 * MB;
/** KV cache bytes per element (f16), and the estimate used when the file does not say its shape. */
const KV_BYTES = 2;
const KV_FALLBACK_BYTES = 64 * MB;

export const importedModelSchema = z
  .object({
    id: z.string().regex(/^m_[a-z0-9]{4,24}$/),
    /** Shown only; from the file's own metadata, cleaned, or the picked file's name. */
    name: z.string().min(1).max(60),
    architecture: z.string().regex(/^[a-z0-9_.-]{1,40}$/),
    mainType: z.string().regex(/^[A-Z0-9_]{1,12}$/),
    parameterCount: z.number().int().positive(),
    sizeBytes: z.number().int().positive(),
    /** Of the copy, hex; matched against TESTED_MODELS. */
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    license: z.string().min(1).max(40).nullable(),
    expectedPeakBytes: z.number().int().positive(),
    minRamBytes: z.number().int().positive(),
    contextTokens: z.number().int().min(128).max(4096),
    importedAt: z.string().min(10).max(40),
  })
  .strict();

export type ImportedModel = z.infer<typeof importedModelSchema>;

export interface ModelPlan {
  readonly expectedPeakBytes: number;
  readonly minRamBytes: number;
  /** Free storage the copy needs, with room to spare. */
  readonly needFreeBytes: number;
}

/** KV cache for the app's context, from the file's own shape; a fixed guess when it is missing. */
export function kvCacheBytes(info: GgufInfo, contextTokens = MODEL_CONTEXT_TOKENS): number {
  const { blockCount, headCount, headCountKv, embeddingLength } = info;
  if (blockCount === null) return KV_FALLBACK_BYTES;
  const headDim = headCount !== null && embeddingLength !== null ? embeddingLength / headCount : null;
  const keyLength = info.keyLength ?? headDim;
  const valueLength = info.valueLength ?? headDim;
  const kvHeads = headCountKv ?? headCount;
  if (keyLength === null || valueLength === null || kvHeads === null) return KV_FALLBACK_BYTES;
  return Math.ceil(blockCount * contextTokens * kvHeads * (keyLength + valueLength) * KV_BYTES);
}

/**
 * Expected resource use, shown before the user confirms (D-180). Weights are memory-mapped and
 * not repacked (D-172), so the file size is the floor; the KV cache and runtime come on top.
 * Estimates until the 10-second check, which measures load time and speed on the phone.
 */
export function planModel(info: GgufInfo): ModelPlan {
  const expectedPeakBytes = info.fileBytes + kvCacheBytes(info) + RUNTIME_OVERHEAD_BYTES;
  const minRamBytes = Math.max(MIN_RAM_FLOOR_BYTES, Math.ceil((expectedPeakBytes * RAM_SHARE) / (256 * MB)) * 256 * MB);
  return { expectedPeakBytes, minRamBytes, needFreeBytes: info.fileBytes + SPARE_STORAGE_BYTES };
}

export type PlanVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: 'too_little_ram' | 'ram_unknown' | 'no_space' };

/** The device check before any copy (docs/models.md install step 1). */
export function checkPlan(plan: ModelPlan, phone: { readonly totalRamBytes: number | null; readonly freeBytes: number }): PlanVerdict {
  if (phone.totalRamBytes === null) return { ok: false, reason: 'ram_unknown' };
  if (phone.totalRamBytes < plan.minRamBytes) return { ok: false, reason: 'too_little_ram' };
  if (phone.freeBytes < plan.needFreeBytes) return { ok: false, reason: 'no_space' };
  return { ok: true };
}

/** The name shown for a model: the file's own name, else the picked file's name without `.gguf`. */
export function displayName(info: GgufInfo, fileName: string | null): string {
  if (info.name !== null) return info.name;
  const base = (fileName ?? '').replace(/\.gguf$/i, '');
  const cleaned = Array.from(base)
    .filter((char) => /[\p{L}\p{N} ._+()-]/u.test(char))
    .join('')
    .trim()
    .slice(0, 60);
  return cleaned.length > 0 ? cleaned : info.architecture;
}

export function newModelId(now: number, random: () => number): string {
  return `m_${now.toString(36)}${Math.floor(random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0')}`;
}

export function toImportedModel(info: GgufInfo, plan: ModelPlan, input: { id: string; sha256: string; fileName: string | null; importedAt: string }): ImportedModel {
  return importedModelSchema.parse({
    id: input.id,
    name: displayName(info, input.fileName),
    architecture: info.architecture,
    mainType: info.mainType,
    parameterCount: info.parameterCount,
    sizeBytes: info.fileBytes,
    sha256: input.sha256,
    license: info.license,
    expectedPeakBytes: plan.expectedPeakBytes,
    minRamBytes: plan.minRamBytes,
    contextTokens: MODEL_CONTEXT_TOKENS,
    importedAt: input.importedAt,
  });
}

/**
 * Files measured with this app (D-172 to D-175), by SHA-256. Any GGUF may be imported; these get
 * a "tested" note with their measured figures. Not a gate.
 */
export const TESTED_MODELS: Readonly<Record<string, { readonly label: string; readonly measuredPeakBytes: number }>> = {
  '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf': { label: 'Qwen3.5 0.8B Q4_0', measuredPeakBytes: 720 * MB },
};

export function testedModel(sha256: string): { readonly label: string; readonly measuredPeakBytes: number } | null {
  return TESTED_MODELS[sha256] ?? null;
}

/** The copy is the file that was checked: same size, same shape. */
export function sameModel(a: GgufInfo, b: GgufInfo): boolean {
  return (
    a.fileBytes === b.fileBytes &&
    a.tensorCount === b.tensorCount &&
    a.parameterCount === b.parameterCount &&
    a.dataBytes === b.dataBytes &&
    a.architecture === b.architecture &&
    a.mainType === b.mainType
  );
}
