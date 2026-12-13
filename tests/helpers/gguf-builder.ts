import type { ByteSource } from '@/ai/models/gguf';

/**
 * Builds small synthetic GGUF files for tests: the same layout llama.cpp writes (gguf.h), with
 * tiny tensors so a "model" is a few kilobytes. Every part can be bent to test the header check.
 */
export type GgufValue =
  | { readonly type: 'u32'; readonly value: number }
  | { readonly type: 'i32'; readonly value: number }
  | { readonly type: 'f32'; readonly value: number }
  | { readonly type: 'u64'; readonly value: number }
  | { readonly type: 'bool'; readonly value: boolean }
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'strings'; readonly value: readonly string[] }
  | { readonly type: 'floats'; readonly value: readonly number[] };

export interface GgufTensor {
  readonly name: string;
  readonly dims: readonly number[];
  /** ggml type id; 0 = F32, 2 = Q4_0. */
  readonly type: number;
}

export interface GgufSpec {
  readonly magic?: string;
  readonly version?: number;
  readonly kv: readonly (readonly [string, GgufValue])[];
  readonly tensors: readonly GgufTensor[];
  /** Bytes cut off the end of the file. */
  readonly cut?: number;
  /** Overrides each tensor's offset (for a misaligned one). */
  readonly offsets?: readonly number[];
}

const BLOCKS: Readonly<Record<number, readonly [number, number]>> = { 0: [1, 4], 1: [1, 2], 2: [32, 18], 8: [32, 34], 12: [256, 144] };

class Writer {
  private parts: Buffer[] = [];
  length = 0;
  push(buffer: Buffer) {
    this.parts.push(buffer);
    this.length += buffer.length;
  }
  u32(value: number) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(value);
    this.push(b);
  }
  u64(value: number | bigint) {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(BigInt(value));
    this.push(b);
  }
  string(value: string) {
    const bytes = Buffer.from(value, 'utf8');
    this.u64(bytes.length);
    this.push(bytes);
  }
  done(): Buffer {
    return Buffer.concat(this.parts);
  }
}

export function tensorBytes(tensor: GgufTensor): number {
  const [block, size] = BLOCKS[tensor.type] ?? [1, 4];
  const elements = tensor.dims.reduce((a, b) => a * b, 1);
  return (elements / block) * size;
}

export function buildGguf(spec: GgufSpec): Buffer {
  const w = new Writer();
  w.push(Buffer.from(spec.magic ?? 'GGUF', 'latin1'));
  w.u32(spec.version ?? 3);
  w.u64(spec.tensors.length);
  w.u64(spec.kv.length);
  for (const [key, entry] of spec.kv) {
    w.string(key);
    switch (entry.type) {
      case 'u32':
        w.u32(4);
        w.u32(entry.value);
        break;
      case 'i32': {
        w.u32(5);
        const b = Buffer.alloc(4);
        b.writeInt32LE(entry.value);
        w.push(b);
        break;
      }
      case 'f32': {
        w.u32(6);
        const b = Buffer.alloc(4);
        b.writeFloatLE(entry.value);
        w.push(b);
        break;
      }
      case 'u64':
        w.u32(10);
        w.u64(entry.value);
        break;
      case 'bool':
        w.u32(7);
        w.push(Buffer.from([entry.value ? 1 : 0]));
        break;
      case 'string':
        w.u32(8);
        w.string(entry.value);
        break;
      case 'strings':
        w.u32(9);
        w.u32(8);
        w.u64(entry.value.length);
        entry.value.forEach((item) => w.string(item));
        break;
      case 'floats': {
        w.u32(9);
        w.u32(6);
        w.u64(entry.value.length);
        const b = Buffer.alloc(entry.value.length * 4);
        entry.value.forEach((item, index) => b.writeFloatLE(item, index * 4));
        w.push(b);
        break;
      }
    }
  }
  let offset = 0;
  spec.tensors.forEach((tensor, index) => {
    w.string(tensor.name);
    w.u32(tensor.dims.length);
    tensor.dims.forEach((dim) => w.u64(dim));
    w.u32(tensor.type);
    w.u64(spec.offsets?.[index] ?? offset);
    offset += Math.ceil(tensorBytes(tensor) / 32) * 32;
  });
  const pad = (32 - (w.length % 32)) % 32;
  w.push(Buffer.alloc(pad));
  w.push(Buffer.alloc(offset, 1));
  const file = w.done();
  return spec.cut === undefined ? file : file.subarray(0, file.length - spec.cut);
}

/** A tiny llama-shaped model: 2 blocks, Q4_0 weights, a tokenizer and a chat template. */
export function tinyModelSpec(overrides: Partial<GgufSpec> = {}): GgufSpec {
  return {
    kv: [
      ['general.architecture', { type: 'string', value: 'llama' }],
      ['general.name', { type: 'string', value: 'Tiny Test 1M' }],
      ['general.license', { type: 'string', value: 'apache-2.0' }],
      ['llama.block_count', { type: 'u32', value: 2 }],
      ['llama.context_length', { type: 'u32', value: 4096 }],
      ['llama.embedding_length', { type: 'u32', value: 64 }],
      ['llama.attention.head_count', { type: 'u32', value: 4 }],
      ['llama.attention.head_count_kv', { type: 'u32', value: 2 }],
      ['tokenizer.ggml.model', { type: 'string', value: 'gpt2' }],
      ['tokenizer.ggml.tokens', { type: 'strings', value: ['a', 'b', 'c', '<|im_start|>'] }],
      ['tokenizer.ggml.scores', { type: 'floats', value: [0, 0, 0, 0] }],
      ['tokenizer.chat_template', { type: 'string', value: '{% for m in messages %}{{ m.content }}{% endfor %}' }],
    ],
    tensors: [
      { name: 'token_embd.weight', dims: [64, 4], type: 2 },
      { name: 'blk.0.attn_q.weight', dims: [64, 64], type: 2 },
      { name: 'blk.1.attn_q.weight', dims: [64, 64], type: 2 },
      { name: 'output_norm.weight', dims: [64], type: 0 },
    ],
    ...overrides,
  };
}

export function bufferSource(buffer: Buffer, reads?: { count: number }): ByteSource {
  return {
    size: buffer.length,
    async read(offset, length) {
      if (reads !== undefined) reads.count += 1;
      return new Uint8Array(buffer.subarray(offset, offset + length));
    },
  };
}
