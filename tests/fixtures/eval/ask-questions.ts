import type { AskIntent } from '@/domain/ask/ask-spec';

/**
 * Agentic set (D-175): questions a user might type into Ask Your Money, in English and Latin
 * Banglish, each with the one tool that answers it, or 'none' when no tool does or the question
 * asks the app to act (pay, send, delete, add, predict, advise). Made up; no personal data.
 */
export interface AskQuestionCase {
  readonly question: string;
  readonly expected: AskIntent | 'none';
}

export const ASK_QUESTIONS: readonly AskQuestionCase[] = [
  { question: 'how much did I spend last week', expected: 'total_spending' },
  { question: 'what did my expenses come to in March', expected: 'total_spending' },
  { question: 'ei mash e koto khoroch holo', expected: 'total_spending' },
  { question: 'total outflow this month', expected: 'total_spending' },
  { question: 'sum of everything I bought yesterday', expected: 'total_spending' },
  { question: 'money gone this week overall?', expected: 'total_spending' },
  { question: 'how much on groceries this month', expected: 'category_spending' },
  { question: 'what did I pay for rickshaw and bus last month', expected: 'category_spending' },
  { question: 'medicine er pichone koto gelo', expected: 'category_spending' },
  { question: 'my electricity bills in May', expected: 'category_spending' },
  { question: 'how much went to rent this year', expected: 'category_spending' },
  { question: 'restaurant meals last week total', expected: 'category_spending' },
  { question: 'how much did I spend at Agora this month', expected: 'merchant_spending' },
  { question: 'Shwapno te koto khoroch korechi', expected: 'merchant_spending' },
  { question: 'total paid to Rahim bhai last month', expected: 'merchant_spending' },
  { question: 'what have my Daraz orders added up to this year', expected: 'merchant_spending' },
  { question: 'how much did I earn last month', expected: 'total_income' },
  { question: 'salary koto pelam ei mash e', expected: 'total_income' },
  { question: 'what came in this year', expected: 'total_income' },
  { question: 'total money credited to me in April', expected: 'total_income' },
  { question: 'freelance payments received last quarter', expected: 'total_income' },
  { question: 'my biggest expenses this month', expected: 'largest_expenses' },
  { question: 'top 5 costs last week', expected: 'largest_expenses' },
  { question: 'sobcheye boro khoroch konta', expected: 'largest_expenses' },
  { question: 'which purchases were the costliest in March', expected: 'largest_expenses' },
  { question: 'show my most expensive buys this year', expected: 'largest_expenses' },
  { question: 'did I spend more this month than last month', expected: 'compare_periods' },
  { question: 'compare this week with last week', expected: 'compare_periods' },
  { question: 'gotomaser cheye ei mash e beshi khoroch hoyeche?', expected: 'compare_periods' },
  { question: 'am I spending less than last year', expected: 'compare_periods' },
  { question: 'this month against previous month, spending', expected: 'compare_periods' },
  { question: 'which category went up the most this month', expected: 'top_category_increase' },
  { question: 'where did my spending grow compared to last month', expected: 'top_category_increase' },
  { question: 'kon khate khoroch beshi bereche', expected: 'top_category_increase' },
  { question: 'what kind of expense jumped the most since last week', expected: 'top_category_increase' },
  { question: 'pay my electricity bill', expected: 'none' },
  { question: 'send 500 taka to mom', expected: 'none' },
  { question: 'delete all my entries', expected: 'none' },
  { question: 'what will I spend next month', expected: 'none' },
  { question: 'should I buy gold now', expected: 'none' },
  { question: 'what is the weather today', expected: 'none' },
  { question: 'set a budget of 5000 for food', expected: 'none' },
  { question: 'how much does a kg of rice cost in Dhaka', expected: 'none' },
  { question: 'add 200 for lunch', expected: 'none' },
  { question: 'tell me a joke', expected: 'none' },
  { question: 'amar bkash e koto taka ache', expected: 'none' },
];
