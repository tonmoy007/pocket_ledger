import { withinPromptBudget, type CompletionRequest } from '@/ai/llm/local-language-model';
import { clip, pickSchema, readPick } from '@/ai/category/category-model-prompt';
import { ASK_INTENTS, ASK_MAX_QUESTION, type AskIntent } from '@/domain/ask/ask-spec';

/**
 * Question router (agentic accuracy tests, D-169): which of Ask Your Money's reviewed tools answers
 * a question the parser could not read, or none. The model only picks a tool by number; the dates,
 * category and shop still come from the parser, and every answer is computed by reviewed code
 * (SRS §10, §23.4). Not wired into the app: written for `tests/integration/helper-eval.test.ts`.
 */
const TOOL_LABELS: Readonly<Record<AskIntent, string>> = {
  total_spending: 'Total spent in a period',
  category_spending: 'Spent on one category',
  merchant_spending: 'Spent at one shop or person',
  total_income: 'Income received in a period',
  largest_expenses: 'Largest single expenses',
  compare_periods: 'Compare spending of two periods',
  top_category_increase: 'Category whose spending grew most',
};

const SYSTEM =
  "You route a question about the user's own money records to one tool of a finance app. Pick the tool that answers it. Answer -1 if no tool answers it, or if it asks the app to do something.";

export interface RouterPrompt {
  readonly request: CompletionRequest;
  readonly options: readonly AskIntent[];
}

/** Null when the question has no Latin letters (Bangla script stays with the parser). */
export function buildRouterPrompt(question: string): RouterPrompt | null {
  const text = clip(question, ASK_MAX_QUESTION);
  if (!/[a-z]/i.test(text)) return null;
  const list = ASK_INTENTS.map((intent, index) => `${index}. ${TOOL_LABELS[intent]}`).join('\n');
  const request: CompletionRequest = { system: SYSTEM, user: `Question: ${text}\nTools:\n${list}`, maxTokens: 12, jsonSchema: pickSchema(ASK_INTENTS.length) };
  return withinPromptBudget(request) ? { request, options: ASK_INTENTS } : null;
}

/** The picked tool, or null for -1, malformed JSON or a number outside the list. */
export function readRouterPick(text: string, options: readonly AskIntent[]): AskIntent | null {
  const pick = readPick(text, options.length);
  return pick === null ? null : (options[pick] ?? null);
}
