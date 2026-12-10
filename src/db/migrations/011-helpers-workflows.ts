import type { Migration } from './types';

const DATE_CHECK = "GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'";

/**
 * Migration 011, the rules-only helper foundation (SRS §24, D-124 to D-139):
 *
 * - `workflow_runs`: the run journal (D-134). One row per run of a built-in workflow, checkpointed
 *   after each step: which step, its status and `refs`, a JSON object of ids and photo file names
 *   only (never amounts, names or text). Runs left `running` when the app stopped become
 *   `interrupted` at the next start, so the resume card can offer Continue or Discard (D-135).
 *   Rows are cleared 7 days after they end.
 * - `helper_stats`: per helper and day, counts only (D-136): runs, kept, fell back, total time.
 *
 * Both describe this phone, not the ledger: on the backup exclusion list (D-54), no
 * `ledger_version` triggers.
 */
export const helpersWorkflows: Migration = {
  version: 11,
  name: 'helpers-workflows',
  up: `
CREATE TABLE workflow_runs (
  id TEXT PRIMARY KEY NOT NULL,
  workflow_id TEXT NOT NULL CHECK (workflow_id IN ('receipt_to_entry', 'salary_day', 'bills_check', 'quick_note', 'new_month', 'weekly_story')),
  trigger TEXT NOT NULL CHECK (trigger IN ('after_scan', 'after_save', 'income_logged', 'app_open', 'week_start', 'month_start', 'run')),
  status TEXT NOT NULL CHECK (status IN ('running', 'waiting_user', 'done', 'stopped', 'discarded', 'interrupted')),
  step_index INTEGER NOT NULL CHECK (step_index >= 0),
  step_count INTEGER NOT NULL CHECK (step_count BETWEEN 1 AND 12),
  refs TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(refs) AND length(refs) <= 4000),
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ended_at TEXT,
  ended_reason TEXT CHECK (ended_reason IS NULL OR length(ended_reason) BETWEEN 1 AND 40),
  CHECK (step_index <= step_count)
) STRICT;
CREATE INDEX idx_workflow_runs_status ON workflow_runs (status, updated_at);
CREATE INDEX idx_workflow_runs_workflow ON workflow_runs (workflow_id, started_at);

CREATE TABLE helper_stats (
  helper_id TEXT NOT NULL CHECK (length(helper_id) BETWEEN 1 AND 40),
  day TEXT NOT NULL CHECK (day ${DATE_CHECK}),
  runs INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
  kept INTEGER NOT NULL DEFAULT 0 CHECK (kept >= 0),
  fell_back INTEGER NOT NULL DEFAULT 0 CHECK (fell_back >= 0),
  total_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_ms >= 0),
  PRIMARY KEY (helper_id, day)
) STRICT, WITHOUT ROWID;
`,
};
