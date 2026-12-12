/**
 * The helper registry (D-124): every on-device "agent" is a helper declared here, in code. None can
 * be added from a file or a setting. A helper reads only the tools its manifest lists (D-125),
 * suggests only the kind of output it names, and has a rules path that works with every model
 * switch off. Until a model provider exists (D-139), every helper runs its rules path.
 */
export const TOOL_IDS = [
  'category_list',
  'category_names',
  'payee_history',
  'word_model',
  'receipt_header',
  'receipt_lines',
  'shop_memory',
  'item_memory',
  'same_day_entries',
  'limit_list',
  'pot_list',
  'card_list',
  'typed_text',
] as const;
export type ToolId = (typeof TOOL_IDS)[number];

/** What a helper may hand back: always a pick, a span or an order among options the app supplies. */
export type SuggestKind = 'category_pick' | 'line_index' | 'entry_pick' | 'field_spans' | 'card_order' | 'pot_pick' | 'item_match';

/** Things no helper ever does (SRS §23.4, D-125); shown on the helper's sheet. */
export const NEVER_DOES = ['save', 'amounts', 'bangla_text', 'whole_ledger', 'network'] as const;
export type NeverDoes = (typeof NEVER_DOES)[number];

export const HELPER_IDS = [
  'category_suggester',
  'shop_reader',
  'line_labeller',
  'already_logged',
  'card_orderer',
  'pot_picker',
  'limit_from_words',
  'note_to_drafts',
  'same_item',
  'pasted_message',
] as const;
export type HelperId = (typeof HELPER_IDS)[number];

export interface HelperManifest {
  readonly id: HelperId;
  readonly reads: readonly ToolId[];
  readonly suggests: SuggestKind;
  /** `ready`: runs today on rules; `later`: listed so the user sees what is coming, never runs. */
  readonly status: 'ready' | 'later';
  /** Languages the model path may read; Bangla always takes the rules path (D-40, D-127). */
  readonly modelLanguages: readonly ('en' | 'latin')[];
  /** Longest a model call may take before the rules answer is used (docs/models.md). */
  readonly budgetMs: number;
  readonly icon: string;
}

export const HELPER_MANIFESTS: readonly HelperManifest[] = [
  { id: 'category_suggester', reads: ['category_list', 'category_names', 'payee_history', 'word_model'], suggests: 'category_pick', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 2000, icon: 'shape-outline' },
  { id: 'shop_reader', reads: ['receipt_header', 'shop_memory'], suggests: 'line_index', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 1500, icon: 'storefront-outline' },
  { id: 'line_labeller', reads: ['receipt_lines', 'item_memory', 'category_list'], suggests: 'category_pick', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 2500, icon: 'format-list-checks' },
  { id: 'already_logged', reads: ['same_day_entries'], suggests: 'entry_pick', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 800, icon: 'content-duplicate' },
  { id: 'card_orderer', reads: ['card_list'], suggests: 'card_order', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 600, icon: 'sort' },
  { id: 'pot_picker', reads: ['pot_list', 'category_list'], suggests: 'pot_pick', status: 'ready', modelLanguages: ['en', 'latin'], budgetMs: 600, icon: 'tray-full' },
  { id: 'limit_from_words', reads: ['typed_text', 'category_list', 'limit_list'], suggests: 'field_spans', status: 'later', modelLanguages: ['en', 'latin'], budgetMs: 1200, icon: 'gauge' },
  { id: 'note_to_drafts', reads: ['typed_text', 'category_list'], suggests: 'field_spans', status: 'later', modelLanguages: ['en', 'latin'], budgetMs: 2000, icon: 'note-text-outline' },
  { id: 'same_item', reads: ['receipt_lines', 'item_memory'], suggests: 'item_match', status: 'later', modelLanguages: ['en', 'latin'], budgetMs: 1500, icon: 'link-variant' },
  { id: 'pasted_message', reads: ['typed_text'], suggests: 'field_spans', status: 'later', modelLanguages: ['en', 'latin'], budgetMs: 1500, icon: 'clipboard-text-outline' },
];

export function manifestFor(id: HelperId): HelperManifest {
  const manifest = HELPER_MANIFESTS.find((item) => item.id === id);
  if (manifest === undefined) throw new RangeError('Unknown helper');
  return manifest;
}

export function isHelperId(value: string): value is HelperId {
  return (HELPER_IDS as readonly string[]).includes(value);
}
