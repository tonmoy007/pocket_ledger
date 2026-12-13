import { GGML_TYPES, LIMITS, cleanLabel, readGguf, type GgufInfo } from '@/ai/models/gguf';
import {
  MIN_RAM_FLOOR_BYTES,
  RUNTIME_OVERHEAD_BYTES,
  SPARE_STORAGE_BYTES,
  checkPlan,
  displayName,
  importedModelSchema,
  kvCacheBytes,
  newModelId,
  planModel,
  sameModel,
  testedModel,
  toImportedModel,
} from '@/ai/models/imported-model';

import { bufferSource, buildGguf, tinyModelSpec, type GgufSpec } from '../helpers/gguf-builder';

const MB = 1024 * 1024;
const GB = 1024 * MB;

async function read(spec: GgufSpec) {
  return readGguf(bufferSource(buildGguf(spec)));
}

async function info(spec: GgufSpec = tinyModelSpec()): Promise<GgufInfo> {
  const result = await read(spec);
  if (!result.ok) throw new Error(`expected a model, got ${result.problem}`);
  return result.info;
}

describe('GGUF header check (D-178)', () => {
  it('reads a well-formed model: architecture, name, licence, parameters, main type, shape', async () => {
    const file = buildGguf(tinyModelSpec());
    const result = await readGguf(bufferSource(file));
    expect(result).toEqual({
      ok: true,
      info: expect.objectContaining({
        version: 3,
        fileBytes: file.length,
        tensorCount: 4,
        architecture: 'llama',
        name: 'Tiny Test 1M',
        license: 'apache-2.0',
        parameterCount: 64 * 4 + 64 * 64 * 2 + 64,
        mainType: 'Q4_0',
        blockCount: 2,
        trainContext: 4096,
        embeddingLength: 64,
        headCount: 4,
        headCountKv: 2,
        hasChatTemplate: true,
      }),
    });
  });

  it('accepts version 2 and refuses other versions and other files', async () => {
    expect((await read(tinyModelSpec({ version: 2 }))).ok).toBe(true);
    expect(await read(tinyModelSpec({ version: 1 }))).toEqual({ ok: false, problem: 'unsupported_version' });
    expect(await read(tinyModelSpec({ version: 4 }))).toEqual({ ok: false, problem: 'unsupported_version' });
    expect(await read(tinyModelSpec({ magic: 'PK\u0003\u0004' }))).toEqual({ ok: false, problem: 'not_gguf' });
    expect(await readGguf(bufferSource(Buffer.from('GGUF')))).toEqual({ ok: false, problem: 'not_gguf' });
    expect(await readGguf(bufferSource(Buffer.alloc(0)))).toEqual({ ok: false, problem: 'not_gguf' });
  });

  it('calls a file cut short truncated, in the data or in the header', async () => {
    expect(await read(tinyModelSpec({ cut: 1 }))).toEqual({ ok: false, problem: 'truncated' });
    const full = buildGguf(tinyModelSpec());
    expect(await readGguf(bufferSource(full.subarray(0, 200)))).toEqual({ ok: false, problem: 'truncated' });
  });

  it('refuses tensor types llama.cpp removed or never had', async () => {
    const spec = tinyModelSpec();
    expect(await read({ ...spec, tensors: [{ name: 'w', dims: [32, 2], type: 31 }] })).toEqual({ ok: false, problem: 'unknown_tensor_type' });
    expect(await read({ ...spec, tensors: [{ name: 'w', dims: [32, 2], type: 999 }] })).toEqual({ ok: false, problem: 'unknown_tensor_type' });
    expect(GGML_TYPES[4]).toBeUndefined();
    expect(GGML_TYPES[2]).toEqual(['Q4_0', 32, 18]);
    expect(GGML_TYPES[12]).toEqual(['Q4_K', 256, 144]);
  });

  it('calls bent headers damaged: misaligned offsets, rows not in whole blocks, duplicate names, too many dims', async () => {
    const spec = tinyModelSpec();
    expect(await read({ ...spec, offsets: [0, 7, 1024, 2048] })).toEqual({ ok: false, problem: 'damaged' });
    expect(await read({ ...spec, tensors: [{ name: 'w', dims: [33, 2], type: 2 }] })).toEqual({ ok: false, problem: 'damaged' });
    expect(await read({ ...spec, tensors: [spec.tensors[0]!, spec.tensors[0]!] })).toEqual({ ok: false, problem: 'damaged' });
    expect(await read({ ...spec, tensors: [{ name: 'w', dims: [1, 1, 1, 1, 1], type: 0 }] })).toEqual({ ok: false, problem: 'damaged' });
    expect(await read({ ...spec, tensors: [] })).toEqual({ ok: false, problem: 'damaged' });
    const dupKey = [...spec.kv, spec.kv[0]!];
    expect(await read({ ...spec, kv: dupKey })).toEqual({ ok: false, problem: 'damaged' });
  });

  it('refuses an architecture name that is not a plain identifier', async () => {
    const spec = tinyModelSpec();
    const kv = spec.kv.map(([key, value]) => (key === 'general.architecture' ? ([key, { type: 'string', value: '../../x' }] as const) : ([key, value] as const)));
    expect(await read({ ...spec, kv })).toEqual({ ok: false, problem: 'damaged' });
    expect(await read({ ...spec, kv: spec.kv.filter(([key]) => key !== 'general.architecture') })).toEqual({ ok: false, problem: 'damaged' });
  });

  it('refuses files that are not text models: vision projectors, no tokenizer, no blocks', async () => {
    const spec = tinyModelSpec();
    const clip = spec.kv.map(([key, value]) => (key === 'general.architecture' ? ([key, { type: 'string', value: 'clip' }] as const) : ([key, value] as const)));
    expect(await read({ ...spec, kv: clip })).toEqual({ ok: false, problem: 'not_language_model' });
    expect(await read({ ...spec, kv: spec.kv.filter(([key]) => key !== 'tokenizer.ggml.tokens') })).toEqual({ ok: false, problem: 'not_language_model' });
    expect(await read({ ...spec, kv: spec.kv.filter(([key]) => key !== 'llama.block_count') })).toEqual({ ok: false, problem: 'not_language_model' });
  });

  it('reads in bounded chunks and reports a failing read as damaged', async () => {
    const reads = { count: 0 };
    const result = await readGguf(bufferSource(buildGguf(tinyModelSpec()), reads));
    expect(result.ok).toBe(true);
    expect(reads.count).toBe(1);
    const broken = { size: 10_000, read: async () => Promise.reject(new Error('permission gone')) };
    expect(await readGguf(broken)).toEqual({ ok: false, problem: 'damaged' });
    expect(LIMITS.headerBytes).toBeGreaterThanOrEqual(64 * MB);
  });

  it('skips a large tokenizer without decoding it', async () => {
    const spec = tinyModelSpec();
    const tokens = Array.from({ length: 50_000 }, (_, index) => `tok${index}`);
    const kv = spec.kv.map(([key, value]) => (key === 'tokenizer.ggml.tokens' ? ([key, { type: 'strings', value: tokens }] as const) : ([key, value] as const)));
    const result = await read({ ...spec, kv });
    expect(result.ok).toBe(true);
  });

  it('cleans names for display: no control or direction marks, capped length', () => {
    expect(cleanLabel('Qwen‮3.5\u0000 0.8B\n')).toBe('Qwen 3.5 0.8B');
    expect(cleanLabel('x'.repeat(100))).toHaveLength(60);
    expect(cleanLabel('   ')).toBeNull();
    expect(cleanLabel(undefined)).toBeNull();
  });
});

describe('expected resource use (D-180)', () => {
  it('adds the KV cache for 512 tokens and the runtime to the file size', async () => {
    const model = await info();
    // 2 blocks x 512 tokens x 2 KV heads x (16 + 16) x 2 bytes.
    expect(kvCacheBytes(model)).toBe(2 * 512 * 2 * 32 * 2);
    const plan = planModel(model);
    expect(plan.expectedPeakBytes).toBe(model.fileBytes + kvCacheBytes(model) + RUNTIME_OVERHEAD_BYTES);
    expect(plan.needFreeBytes).toBe(model.fileBytes + SPARE_STORAGE_BYTES);
    expect(plan.minRamBytes).toBe(MIN_RAM_FLOOR_BYTES);
  });

  it('matches the measured Qwen3.5 0.8B within 10% (D-172: about 0.71 GB on top of the app)', async () => {
    const qwen = { ...(await info()), fileBytes: 563_036_064, blockCount: 24, headCountKv: 2, keyLength: 256, valueLength: 256 };
    const peak = planModel(qwen).expectedPeakBytes;
    expect(peak / (0.71 * GB)).toBeGreaterThan(0.9);
    expect(peak / (0.71 * GB)).toBeLessThan(1.1);
    expect(planModel(qwen).minRamBytes).toBe(MIN_RAM_FLOOR_BYTES);
  });

  it('asks bigger models for more memory, three times their peak', async () => {
    const big = { ...(await info()), fileBytes: Math.round(2.5 * GB) };
    expect(planModel(big).minRamBytes).toBeGreaterThanOrEqual(8 * GB);
    expect(planModel(big).minRamBytes % (256 * MB)).toBe(0);
  });

  it('falls back to a fixed KV estimate when the file does not give its shape', async () => {
    expect(kvCacheBytes({ ...(await info()), headCount: null, headCountKv: null })).toBe(64 * MB);
    expect(kvCacheBytes({ ...(await info()), blockCount: null })).toBe(64 * MB);
  });

  it('checks the phone before any copy: memory, unknown memory, free storage', async () => {
    const plan = planModel(await info());
    expect(checkPlan(plan, { totalRamBytes: 8 * GB, freeBytes: 10 * GB })).toEqual({ ok: true });
    expect(checkPlan(plan, { totalRamBytes: 4 * GB, freeBytes: 10 * GB })).toEqual({ ok: false, reason: 'too_little_ram' });
    expect(checkPlan(plan, { totalRamBytes: null, freeBytes: 10 * GB })).toEqual({ ok: false, reason: 'ram_unknown' });
    expect(checkPlan(plan, { totalRamBytes: 8 * GB, freeBytes: plan.needFreeBytes - 1 })).toEqual({ ok: false, reason: 'no_space' });
  });
});

describe('imported model record', () => {
  it('names the model from the file, else from the picked file name, cleaned', async () => {
    const model = await info();
    expect(displayName(model, 'whatever.gguf')).toBe('Tiny Test 1M');
    expect(displayName({ ...model, name: null }, 'my-model.Q4_0.gguf')).toBe('my-model.Q4_0');
    expect(displayName({ ...model, name: null }, '<script>.gguf')).toBe('script');
    expect(displayName({ ...model, name: null }, null)).toBe('llama');
  });

  it('builds a valid record and refuses a bad id or hash', async () => {
    const model = await info();
    const id = newModelId(1_765_000_000_000, () => 0.5);
    expect(id).toMatch(/^m_[a-z0-9]+$/);
    const record = toImportedModel(model, planModel(model), { id, sha256: 'a'.repeat(64), fileName: 'x.gguf', importedAt: '2026-12-13T10:00:00.000Z' });
    expect(record).toMatchObject({ id, name: 'Tiny Test 1M', architecture: 'llama', mainType: 'Q4_0', contextTokens: 512, license: 'apache-2.0' });
    expect(importedModelSchema.safeParse({ ...record, id: '../x' }).success).toBe(false);
    expect(importedModelSchema.safeParse({ ...record, sha256: 'xyz' }).success).toBe(false);
    expect(importedModelSchema.safeParse({ ...record, extra: 1 }).success).toBe(false);
  });

  it('knows the measured Qwen3.5 0.8B file by its hash, as a note and not a gate', () => {
    expect(testedModel('57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf')?.label).toBe('Qwen3.5 0.8B Q4_0');
    expect(testedModel('0'.repeat(64))).toBeNull();
  });

  it('treats a copy with another shape as a different file', async () => {
    const model = await info();
    expect(sameModel(model, { ...model })).toBe(true);
    expect(sameModel(model, { ...model, fileBytes: model.fileBytes + 1 })).toBe(false);
    expect(sameModel(model, { ...model, parameterCount: 1 })).toBe(false);
  });
});

describe('header walk on a slow phone', () => {
  it('skips a 150,000-word tokenizer spread over many chunks, with few reads', async () => {
    const spec = tinyModelSpec();
    // Long words so the list spans several 1 MB chunks and words cross chunk edges.
    const tokens = Array.from({ length: 150_000 }, (_, index) => `token-${index}-${'x'.repeat(index % 23)}`);
    const kv = spec.kv.map(([key, value]) => (key === 'tokenizer.ggml.tokens' ? ([key, { type: 'strings', value: tokens }] as const) : ([key, value] as const)));
    const file = buildGguf({ ...spec, kv });
    const reads = { count: 0 };
    const result = await readGguf(bufferSource(file, reads));
    expect(result.ok).toBe(true);
    expect(file.length).toBeGreaterThan(3 * MB);
    expect(reads.count).toBeLessThanOrEqual(Math.ceil(file.length / MB) + 2);
  });

  it('still calls a word list cut mid-word truncated', async () => {
    const spec = tinyModelSpec();
    const tokens = Array.from({ length: 200_000 }, (_, index) => `w${index}`);
    const kv = spec.kv.map(([key, value]) => (key === 'tokenizer.ggml.tokens' ? ([key, { type: 'strings', value: tokens }] as const) : ([key, value] as const)));
    const file = buildGguf({ ...spec, kv });
    expect(await readGguf(bufferSource(file.subarray(0, 1_500_000)))).toEqual({ ok: false, problem: 'truncated' });
  });
});
