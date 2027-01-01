import { questionPoints } from "./rubric";
import { dictationNorms } from "./scoring";
import type { Question, ShareSettings, TestVariant } from "./types";

type Settings = Pick<ShareSettings, "randomize" | "reveal_answers">;

/** One text for values that mean the same: no outer spaces, no empty fields, keys in one order. */
function canonical(value: unknown): unknown {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, canonical(item)])
    .filter(([, item]) => item !== undefined && item !== null && item !== "" && !(Array.isArray(item) && !item.length)));
}
// Stored fields that the type of a question does not use are not validated: they may hold anything.
const sorted = (list: unknown) => Array.isArray(list) ? list.map((item) => JSON.stringify(canonical(item))).sort() : list;

/** What of a question reaches the student or the grader; the defaults are those of the grader. */
function content(question: Question, { randomize, reveal_answers }: Settings) {
  const { type, options, pairs } = question, problem = type === "problem";
  return JSON.stringify(canonical({
    type, question: question.question, items: question.items, unit: question.unit, formula: question.formula,
    // A shuffled link gives every student an order of their own.
    options: randomize ? sorted(options) : options, pairs: randomize ? sorted(pairs) : pairs,
    // The key of an essay is the teacher's private notes.
    correct_answer: type !== "essay" && question.correct_answer, correct_answers: sorted(question.correct_answers),
    explanation: reveal_answers && question.explanation,
    variables: problem && question.variables?.map((variable) => ({ ...variable, step: variable.step ?? 1 })),
    tolerance: problem && (question.tolerance ?? 1), answer_kind: problem && (question.answer_kind ?? "number"),
    dictation_mode: type === "dictation" && (question.dictation_mode ?? "dictation"), grade_norms: type === "dictation" && dictationNorms(question),
    criteria: question.criteria, min_words: question.min_words || undefined,
  }));
}

/**
 * How many questions of a link differ from the saved test: changed, added or removed.
 * Zero: only the order, the instructions or the points do. Null: students get the same test.
 */
export function outdatedQuestions(snapshot: TestVariant, saved: TestVariant, settings: Settings): number | null {
  const describe = (variant: TestVariant) => {
    const points = questionPoints(variant), questions = variant.questions.map((question) => content(question, settings));
    const worth = variant.questions.map((question, index) => JSON.stringify([questions[index], points?.get(question.id) ?? 1]));
    return { questions, rest: JSON.stringify([canonical(variant.instructions ?? ""), settings.randomize ? worth.sort() : worth]) };
  };
  const old = describe(snapshot), now = describe(saved), left = [...now.questions];
  for (const question of old.questions) {
    const at = left.indexOf(question);
    if (at >= 0) left.splice(at, 1);
  }
  const same = now.questions.length - left.length;
  // A replaced question is one difference, not two.
  return Math.max(old.questions.length, now.questions.length) - same || (old.rest === now.rest ? null : 0);
}
