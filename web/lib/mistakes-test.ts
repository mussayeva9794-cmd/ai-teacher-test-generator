import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import { boardItems } from "./board-review";
import { dictionaries } from "./i18n/dictionaries/index";
import { testLocale } from "./i18n/config";
import { MAX_QUESTIONS } from "./question-order";
import { isValidVariant, isWrittenType } from "./question-validation";
import type { Question, TestRow, TestVariant } from "./types";

/** Where a question of the original test is found: ids repeat across variants. */
export type QuestionRef = { variant: string; id: string };

// What makes two questions the same task, whatever order their options are stored in.
const taskKey = (q: Question) => JSON.stringify([
  q.type, q.question, [...q.options ?? []].sort(), q.correct_answer, [...q.correct_answers ?? []].sort(),
  (q.pairs ?? []).map(({ left, right }) => [left, right]).sort(), q.items, q.formula,
  (q.variables ?? []).map(({ name, min, max, step }) => [name, min, max, step]), q.unit, q.tolerance, q.answer_kind, q.dictation_mode,
], (_, value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim() : value);

/** The sizes a teacher can choose besides "all" (which stops at MAX_QUESTIONS): none for a test that is short anyway. */
export const mistakeCounts = (total: number) => [5, 10, 15, 20].filter((count) => count < total);

/**
 * The questions the board review shows, of every variant together, each task once, hardest first. Those without a percentage
 * come last, and at the very end those without a single confirmed mistake. A written work has nothing to pick from.
 */
export function mistakeQuestions(variants: TestRow["variants"], attempts: AnalyticsAttempt[]): QuestionRef[] {
  const seen = new Set<string>();
  const items = Object.entries(variants).flatMap(([variant, { questions }]) => {
    const byId = new Map(questions.map((question) => [question.id, question]));
    // The board fills a problem with example numbers; the test needs the original.
    const data = analyzeVariant(variant, attempts, questions);
    const averages = new Map(data.questions.map(({ id, average }) => [id, average ?? 1]));
    return boardItems(data, questions, attempts).map(({ percent, changed, question: { id } }) => (
      { place: percent ?? (!changed && averages.get(id)! < 1 ? 100 : 101), variant, id, question: byId.get(id)! }));
  }).sort((a, b) => a.place - b.place);
  if (items.every(({ question }) => isWrittenType(question.type))) return [];
  return items.flatMap(({ variant, id, question }) => {
    const key = taskKey(question);
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ variant, id }];
  });
}

/** Reads the request of the browser; null when it is not a list of 1 to MAX_QUESTIONS questions. */
export function readQuestionRefs(value: unknown): QuestionRef[] | null {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_QUESTIONS &&
    value.every((ref) => ref && typeof ref.variant === "string" && typeof ref.id === "string") ? value : null;
}

/**
 * The new test: one variant for the whole class, so the teacher edits every question once. Null when a question
 * is no longer in the original. The table of a СОР/СОЧ stays behind: its points were for the whole original work.
 */
export function mistakesTest(source: Pick<TestRow, "title" | "language" | "variants">, refs: QuestionRef[]): { title: string; variants: TestRow["variants"] } | null {
  const found = refs.map(({ variant, id }) => Object.hasOwn(source.variants, variant)
    ? source.variants[variant].questions.find((question) => question.id === id) : undefined);
  const title = [dictionaries[testLocale(source.language)].testPage.mistakesTitle, source.title.trim()].filter(Boolean).join(": ").slice(0, 180);
  const { sources, source_text } = source.variants[refs[0].variant] ?? {};
  const variant = {
    title, instructions: "", ...(sources ? { sources } : {}), ...(source_text ? { source_text } : {}),
    // Fresh ids: the same id may stand for different questions in two variants.
    questions: found.map((question, index) => question && { ...question, id: `mistake-${index + 1}` }),
  };
  return isValidVariant(variant) ? { title, variants: { "Variant A": variant satisfies TestVariant } } : null;
}
