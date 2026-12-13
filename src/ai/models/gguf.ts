/**
 * Reads and checks the header of a GGUF model file the user picked (D-178), before anything is
 * copied and again on the copy before it is kept. Pure TypeScript over a byte source, so it is
 * tested without a phone and never hands llama.cpp a file whose header it could not walk.
 *
 * Format (llama.cpp `ggml/include/gguf.h`, version 2 and 3, little-endian): magic "GGUF", u32
 * version, u64 tensor count, u64 key/value count, the key/values, the tensor infos, padding to
 * `general.alignment` (default 32), then the tensor data. Every count, length and offset is
 * bounded here; anything out of bounds is "damaged". Metadata strings are untrusted: they are
 * only ever shown, after `cleanLabel`, and never used as a path, a prompt or a key.
 */
export interface ByteSource {
  /** Total size in bytes. */
  readonly size: number;
  /** Up to `length` bytes from `offset`; fewer only at the end of the file. */
  read(offset: number, length: number): Promise<Uint8Array>;
}

export type GgufProblem = 'not_gguf' | 'unsupported_version' | 'damaged' | 'truncated' | 'unknown_tensor_type' | 'not_language_model';

export interface GgufInfo {
  readonly version: number;
  readonly fileBytes: number;
  readonly tensorCount: number;
  /** `general.architecture`, e.g. `qwen35` or `llama`. */
  readonly architecture: string;
  /** `general.name`, cleaned; null when absent. */
  readonly name: string | null;
  /** `general.license`, cleaned; null when absent. */
  readonly license: string | null;
  /** Sum of all tensor elements. */
  readonly parameterCount: number;
  /** The tensor type holding the most bytes, e.g. `Q4_0`. */
  readonly mainType: string;
  /** Bytes of tensor data the file must hold after its header. */
  readonly dataBytes: number;
  readonly blockCount: number | null;
  readonly trainContext: number | null;
  readonly embeddingLength: number | null;
  readonly headCount: number | null;
  readonly headCountKv: number | null;
  readonly keyLength: number | null;
  readonly valueLength: number | null;
  readonly hasChatTemplate: boolean;
}

export type GgufResult = { readonly ok: true; readonly info: GgufInfo } | { readonly ok: false; readonly problem: GgufProblem };

/**
 * ggml tensor types: [block size, bytes per block], from llama.rn 0.13.0's vendored ggml
 * (`ggml.h` enum, `ggml-common.h` block structs, checked with sizeof on the host). Types
 * llama.cpp removed from GGUF (4, 5, 31 to 33, 36 to 38) are absent, so such a file is refused.
 */
export const GGML_TYPES: Readonly<Record<number, readonly [name: string, blockSize: number, typeSize: number]>> = {
  0: ['F32', 1, 4],
  1: ['F16', 1, 2],
  2: ['Q4_0', 32, 18],
  3: ['Q4_1', 32, 20],
  6: ['Q5_0', 32, 22],
  7: ['Q5_1', 32, 24],
  8: ['Q8_0', 32, 34],
  9: ['Q8_1', 32, 36],
  10: ['Q2_K', 256, 84],
  11: ['Q3_K', 256, 110],
  12: ['Q4_K', 256, 144],
  13: ['Q5_K', 256, 176],
  14: ['Q6_K', 256, 210],
  15: ['Q8_K', 256, 292],
  16: ['IQ2_XXS', 256, 66],
  17: ['IQ2_XS', 256, 74],
  18: ['IQ3_XXS', 256, 98],
  19: ['IQ1_S', 256, 50],
  20: ['IQ4_NL', 32, 18],
  21: ['IQ3_S', 256, 110],
  22: ['IQ2_S', 256, 82],
  23: ['IQ4_XS', 256, 136],
  24: ['I8', 1, 1],
  25: ['I16', 1, 2],
  26: ['I32', 1, 4],
  27: ['I64', 1, 8],
  28: ['F64', 1, 8],
  29: ['IQ1_M', 256, 56],
  30: ['BF16', 1, 2],
  34: ['TQ1_0', 256, 54],
  35: ['TQ2_0', 256, 66],
  39: ['MXFP4', 32, 17],
  40: ['NVFP4', 64, 36],
  41: ['Q1_0', 128, 18],
  42: ['Q2_0', 64, 18],
  43: ['F8_E4M3', 1, 1],
};

/** Header limits: well above real models (a 256k-word tokenizer is under 10 MB), far below a phone's memory. */
export const LIMITS = {
  headerBytes: 96 * 1024 * 1024,
  keyValues: 8192,
  tensors: 65_536,
  keyBytes: 256,
  stringBytes: 4 * 1024 * 1024,
  arrayItems: 16_000_000,
  dims: 4,
} as const;

const CHUNK = 1024 * 1024;
const DEFAULT_ALIGNMENT = 32;
/** Architectures that are not text models llama.rn can chat with (vision projectors, speech). */
const NOT_LANGUAGE = new Set(['clip', 'whisper', 'wav_tokenizer', 'mmproj']);

class Problem extends Error {
  constructor(readonly problem: GgufProblem) {
    super(problem);
  }
}

/**
 * Buffered little-endian reader over a byte source, bounded to the header limit. Allocation-light
 * on purpose: a tokenizer holds hundreds of thousands of strings, and a slow phone must not spend
 * the walk in garbage collection (one DataView per 1 MB chunk, no BigInt per value).
 */
class Reader {
  private buffer: Uint8Array = new Uint8Array(0);
  private view: DataView = new DataView(new ArrayBuffer(0));
  private start = 0;
  position = 0;

  constructor(private readonly source: ByteSource) {}

  /** Makes `length` bytes from the position readable and returns their index in the buffer. */
  private async need(length: number): Promise<number> {
    if (this.position + length > LIMITS.headerBytes) throw new Problem('damaged');
    if (this.position + length > this.source.size) throw new Problem('truncated');
    const end = this.start + this.buffer.length;
    if (this.position < this.start || this.position + length > end) {
      const bytes = await this.source.read(this.position, Math.max(length, CHUNK));
      if (bytes.length < length) throw new Problem('truncated');
      this.buffer = bytes;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      this.start = this.position;
    }
    const at = this.position - this.start;
    this.position += length;
    return at;
  }

  async u32(): Promise<number> {
    const at = await this.need(4);
    return this.view.getUint32(at, true);
  }

  /** u64 as two halves; values past 2^53 are refused as damaged. */
  async u64(): Promise<number> {
    const at = await this.need(8);
    const low = this.view.getUint32(at, true);
    const high = this.view.getUint32(at + 4, true);
    if (high >= 0x200000) throw new Problem('damaged');
    return high * 0x100000000 + low;
  }

  /** i64 that must be non-negative (counts and sizes). */
  async i64(): Promise<number> {
    const at = await this.need(8);
    const low = this.view.getUint32(at, true);
    const high = this.view.getInt32(at + 4, true);
    if (high < 0 || high >= 0x200000) throw new Problem('damaged');
    return high * 0x100000000 + low;
  }

  /** `length` bytes as a view on the buffer (valid until the next read). */
  async bytes(length: number): Promise<Uint8Array> {
    const at = await this.need(length);
    return this.buffer.subarray(at, at + length);
  }

  async skip(length: number): Promise<void> {
    if (this.position + length > LIMITS.headerBytes) throw new Problem('damaged');
    if (this.position + length > this.source.size) throw new Problem('truncated');
    this.position += length;
  }

  /**
   * Skips `count` strings without a promise per string: lengths are read straight from the buffer
   * and the buffer is refilled only when one runs past it. This is the tokenizer's word list.
   */
  async skipStrings(count: number, maxBytes: number): Promise<void> {
    let index = 0;
    while (index < count) {
      const at = this.position - this.start;
      if (at >= 0 && at + 8 <= this.buffer.length) {
        const high = this.view.getUint32(at + 4, true);
        const length = high * 0x100000000 + this.view.getUint32(at, true);
        if (high >= 0x200000 || length > maxBytes) throw new Problem('damaged');
        const next = this.position + 8 + length;
        if (next > LIMITS.headerBytes) throw new Problem('damaged');
        if (next > this.source.size) throw new Problem('truncated');
        this.position = next;
        index += 1;
        continue;
      }
      // Refill from the length's position, then read it on the next pass.
      await this.need(8);
      this.position -= 8;
    }
  }

  /** A GGUF string: u64 length, then UTF-8 bytes. `keep` false skips it without decoding. */
  async string(maxBytes: number, keep: boolean): Promise<string | null> {
    const length = await this.u64();
    if (length > maxBytes) throw new Problem('damaged');
    if (!keep) {
      await this.skip(length);
      return null;
    }
    return decodeUtf8(await this.bytes(length));
  }
}

function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  // Hermes without TextDecoder: keys and labels are ASCII in practice; anything else is dropped by cleanLabel.
  return String.fromCharCode(...bytes.filter((byte) => byte < 0x80));
}

/** Byte width of fixed-size GGUF value types; strings (8) and arrays (9) are variable. */
const VALUE_BYTES: Readonly<Record<number, number>> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

type Scalar = number | string | boolean;

async function readScalar(reader: Reader, type: number, keepString: boolean): Promise<Scalar | null> {
  if (type === 8) return reader.string(LIMITS.stringBytes, keepString);
  const width = VALUE_BYTES[type];
  if (width === undefined) throw new Problem('damaged');
  const view = await reader.bytes(width);
  const data = new DataView(view.buffer, view.byteOffset, width);
  // Scalars are a few dozen keys per file: one small view each is fine here.
  switch (type) {
    case 0:
      return data.getUint8(0);
    case 1:
      return data.getInt8(0);
    case 2:
      return data.getUint16(0, true);
    case 3:
      return data.getInt16(0, true);
    case 4:
      return data.getUint32(0, true);
    case 5:
      return data.getInt32(0, true);
    case 6:
      return data.getFloat32(0, true);
    case 7:
      return data.getUint8(0) !== 0;
    case 10: {
      const value = data.getBigUint64(0, true);
      return value > BigInt(Number.MAX_SAFE_INTEGER) ? Number.NaN : Number(value);
    }
    case 11: {
      const value = data.getBigInt64(0, true);
      return value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER) ? Number.NaN : Number(value);
    }
    default:
      return data.getFloat64(0, true);
  }
}

async function skipArray(reader: Reader): Promise<void> {
  const type = await reader.u32();
  const count = await reader.u64();
  if (count > LIMITS.arrayItems) throw new Problem('damaged');
  if (type === 8) {
    await reader.skipStrings(count, LIMITS.stringBytes);
    return;
  }
  const width = VALUE_BYTES[type];
  // Nested arrays are not used by llama.cpp models; refusing them keeps the walk bounded.
  if (width === undefined) throw new Problem('damaged');
  await reader.skip(count * width);
}

/** Only short strings are kept: names, the architecture, the tokenizer kind. */
const KEEP_STRING = new Set(['general.architecture', 'general.name', 'general.license', 'tokenizer.ggml.model']);

/** Control characters and the marks that reverse or isolate text direction. */
function hidden(code: number): boolean {
  return code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x200e || code === 0x200f || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
}

/** Strips control and direction-override characters and caps the length, for display only. */
export function cleanLabel(value: string | null | undefined, max = 60): string | null {
  if (typeof value !== 'string') return null;
  const visible = Array.from(value, (char) => (hidden(char.codePointAt(0) ?? 0) ? ' ' : char)).join('');
  const cleaned = visible.replace(/\s+/g, ' ').trim();
  if (cleaned.length === 0) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function positiveInt(value: Scalar | undefined): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export async function readGguf(source: ByteSource): Promise<GgufResult> {
  try {
    return { ok: true, info: await walk(source) };
  } catch (error) {
    if (error instanceof Problem) return { ok: false, problem: error.problem };
    // A read that failed (file moved, permission gone) is reported as damaged: nothing was kept.
    return { ok: false, problem: 'damaged' };
  }
}

async function walk(source: ByteSource): Promise<GgufInfo> {
  if (!Number.isSafeInteger(source.size) || source.size < 24) throw new Problem('not_gguf');
  const reader = new Reader(source);
  const magic = await reader.bytes(4);
  if (magic[0] !== 0x47 || magic[1] !== 0x47 || magic[2] !== 0x55 || magic[3] !== 0x46) throw new Problem('not_gguf');
  const version = await reader.u32();
  if (version !== 2 && version !== 3) throw new Problem('unsupported_version');
  const tensorCount = await reader.i64();
  const kvCount = await reader.i64();
  if (tensorCount === 0 || tensorCount > LIMITS.tensors || kvCount > LIMITS.keyValues) throw new Problem('damaged');

  const meta = new Map<string, Scalar>();
  const seen = new Set<string>();
  for (let index = 0; index < kvCount; index += 1) {
    const key = await reader.string(LIMITS.keyBytes, true);
    if (key === null || key.length === 0 || seen.has(key)) throw new Problem('damaged');
    seen.add(key);
    const type = await reader.u32();
    if (type === 9) {
      await skipArray(reader);
      continue;
    }
    const value = await readScalar(reader, type, KEEP_STRING.has(key));
    if (value !== null) meta.set(key, value);
  }

  const architecture = meta.get('general.architecture');
  if (typeof architecture !== 'string' || !/^[a-z0-9_.-]{1,40}$/i.test(architecture)) throw new Problem('damaged');
  const arch = architecture.toLowerCase();
  const alignmentValue = meta.get('general.alignment');
  const alignment = alignmentValue === undefined ? DEFAULT_ALIGNMENT : positiveInt(alignmentValue);
  if (alignment === null || (alignment & (alignment - 1)) !== 0 || alignment > 65_536) throw new Problem('damaged');

  let parameterCount = 0;
  let dataBytes = 0;
  const bytesPerType = new Map<number, number>();
  const names = new Set<string>();
  for (let index = 0; index < tensorCount; index += 1) {
    const name = await reader.string(LIMITS.keyBytes, true);
    if (name === null || names.has(name)) throw new Problem('damaged');
    names.add(name);
    const dims = await reader.u32();
    if (dims < 1 || dims > LIMITS.dims) throw new Problem('damaged');
    let elements = 1;
    let first = 0;
    for (let dim = 0; dim < dims; dim += 1) {
      const size = await reader.i64();
      if (dim === 0) first = size;
      elements *= size;
      if (!Number.isSafeInteger(elements)) throw new Problem('damaged');
    }
    const typeId = await reader.u32();
    const type = GGML_TYPES[typeId];
    if (type === undefined) throw new Problem('unknown_tensor_type');
    const offset = await reader.u64();
    const [, blockSize, typeSize] = type;
    if (first % blockSize !== 0 || offset % alignment !== 0) throw new Problem('damaged');
    const bytes = (elements / blockSize) * typeSize;
    const end = offset + bytes;
    if (!Number.isSafeInteger(end)) throw new Problem('damaged');
    dataBytes = Math.max(dataBytes, end);
    parameterCount += elements;
    if (dims >= 2) bytesPerType.set(typeId, (bytesPerType.get(typeId) ?? 0) + bytes);
  }

  const dataStart = Math.ceil(reader.position / alignment) * alignment;
  if (dataStart + dataBytes > source.size) throw new Problem('truncated');

  const blockCount = positiveInt(meta.get(`${arch}.block_count`));
  if (NOT_LANGUAGE.has(arch) || blockCount === null || !seen.has('tokenizer.ggml.model') || !seen.has('tokenizer.ggml.tokens')) {
    throw new Problem('not_language_model');
  }

  let mainTypeId = -1;
  let mainBytes = -1;
  for (const [typeId, bytes] of bytesPerType) {
    if (bytes > mainBytes) {
      mainTypeId = typeId;
      mainBytes = bytes;
    }
  }

  return {
    version,
    fileBytes: source.size,
    tensorCount,
    architecture: arch,
    name: cleanLabel(meta.get('general.name') as string | undefined),
    license: cleanLabel(meta.get('general.license') as string | undefined, 40),
    parameterCount,
    mainType: GGML_TYPES[mainTypeId]?.[0] ?? 'F32',
    dataBytes,
    blockCount,
    trainContext: positiveInt(meta.get(`${arch}.context_length`)),
    embeddingLength: positiveInt(meta.get(`${arch}.embedding_length`)),
    headCount: positiveInt(meta.get(`${arch}.attention.head_count`)),
    headCountKv: positiveInt(meta.get(`${arch}.attention.head_count_kv`)),
    keyLength: positiveInt(meta.get(`${arch}.attention.key_length`)),
    valueLength: positiveInt(meta.get(`${arch}.attention.value_length`)),
    hasChatTemplate: seen.has('tokenizer.chat_template'),
  };
}
