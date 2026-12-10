import type { HelperId } from '@/ai/helpers/manifests';

/**
 * The six built-in workflows (D-128). The app is the agent: each is a fixed list of steps the
 * workflow runner walks, checkpointing after each (D-134). Helpers fill in picks inside steps; no
 * model ever chooses a step. They can be switched off, not edited; custom workflows come later
 * (D-129). Triggers are foreground events only (D-130).
 */
export const WORKFLOW_IDS = ['receipt_to_entry', 'salary_day', 'bills_check', 'quick_note', 'new_month', 'weekly_story'] as const;
export type WorkflowId = (typeof WORKFLOW_IDS)[number];

export const WORKFLOW_TRIGGERS = ['after_scan', 'after_save', 'income_logged', 'app_open', 'week_start', 'month_start', 'run'] as const;
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number];

export const RUN_STATUSES = ['running', 'waiting_user', 'done', 'stopped', 'discarded', 'interrupted'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export interface WorkflowDefinition {
  readonly id: WorkflowId;
  readonly trigger: WorkflowTrigger;
  /** Step ids, in order; the UI labels them (`workflows.step.<id>`). */
  readonly steps: readonly string[];
  readonly helpers: readonly HelperId[];
  /** `ready`: runs in this version; `later`: shown, never runs (Quick note with M6, Weekly story with H2). */
  readonly status: 'ready' | 'later';
  /** Started by the user (a scan), so it can be resumed; app-open runs simply run again (D-135). */
  readonly resumable: boolean;
  readonly icon: string;
}

export const WORKFLOWS: readonly WorkflowDefinition[] = [
  {
    id: 'receipt_to_entry',
    trigger: 'after_scan',
    steps: ['read_text', 'find_shop', 'label_lines', 'check_logged', 'review', 'save'],
    helpers: ['shop_reader', 'line_labeller', 'already_logged', 'category_suggester'],
    status: 'ready',
    resumable: true,
    icon: 'receipt-text-outline',
  },
  { id: 'salary_day', trigger: 'income_logged', steps: ['notice_income', 'offer_split'], helpers: ['pot_picker'], status: 'ready', resumable: false, icon: 'cash-plus' },
  { id: 'bills_check', trigger: 'app_open', steps: ['find_due', 'order_cards'], helpers: ['card_orderer'], status: 'ready', resumable: false, icon: 'calendar-check-outline' },
  { id: 'quick_note', trigger: 'run', steps: ['read_note', 'make_drafts', 'review'], helpers: ['note_to_drafts'], status: 'later', resumable: true, icon: 'note-text-outline' },
  { id: 'new_month', trigger: 'month_start', steps: ['close_month', 'refresh_ideas'], helpers: ['card_orderer'], status: 'ready', resumable: false, icon: 'calendar-month-outline' },
  { id: 'weekly_story', trigger: 'week_start', steps: ['gather_week', 'tell_story'], helpers: ['card_orderer'], status: 'later', resumable: false, icon: 'book-open-page-variant-outline' },
];

export function workflowFor(id: WorkflowId): WorkflowDefinition {
  const found = WORKFLOWS.find((workflow) => workflow.id === id);
  if (found === undefined) throw new RangeError('Unknown workflow');
  return found;
}
