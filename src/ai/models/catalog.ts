/**
 * The model catalog (docs/models.md): the only models the app will load. Compiled in; no name,
 * path or URL from a file, a setting or the user is ever accepted. The one entry ships inside the
 * Android APK (D-160): the build checks the file against `sha256` (scripts/fetch-model.sh), and the
 * APK signature protects it after that, so the app checks its size, not its hash, when it copies it.
 */
export interface CatalogModel {
  readonly id: string;
  readonly capability: 'llm';
  readonly provider: 'llama_rn';
  /** Shown to the user; a product name, never translated. */
  readonly name: string;
  readonly fileName: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  /** Where the weights come from and where this GGUF file comes from, without a scheme: shown, never opened by the app. */
  readonly officialPage: string;
  readonly filePage: string;
  readonly license: 'Apache-2.0';
  /** Languages a helper may send it. Bangla always takes the rules path (D-40, D-127). */
  readonly languages: readonly ('en' | 'latin')[];
  /** D-58: installed LLMs need 6 GB of RAM by default. */
  readonly minRamBytes: number;
  /** Free storage needed for the one-time copy out of the APK, with room to spare. */
  readonly minFreeBytes: number;
  /** Planning figure until measured on the phone (PSS with the weights mapped). */
  readonly expectedPeakBytes: number;
  /** Context the app opens it with: one short call (D-58: ≤ 150 prompt tokens, ≤ 16 out). */
  readonly contextTokens: number;
  readonly bundled: boolean;
}

const MB = 1024 * 1024;
const GB = 1024 * MB;

export const QWEN35_08B_Q4: CatalogModel = {
  id: 'qwen3_5_0_8b_q4_0',
  capability: 'llm',
  provider: 'llama_rn',
  name: 'Qwen3.5 0.8B',
  fileName: 'Qwen3.5-0.8B-Q4_0.gguf',
  sizeBytes: 563_036_064,
  sha256: '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf',
  officialPage: 'huggingface.co/Qwen/Qwen3.5-0.8B',
  filePage: 'huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF',
  license: 'Apache-2.0',
  languages: ['en', 'latin'],
  minRamBytes: 6 * GB - 512 * MB,
  minFreeBytes: 563_036_064 + 300 * MB,
  expectedPeakBytes: 700 * MB,
  contextTokens: 512,
  bundled: true,
};

export const MODEL_CATALOG: readonly CatalogModel[] = [QWEN35_08B_Q4];

/** The model that ships inside this build. */
export const BUNDLED_MODEL: CatalogModel = QWEN35_08B_Q4;

export function catalogModel(id: string): CatalogModel | null {
  return MODEL_CATALOG.find((model) => model.id === id) ?? null;
}
