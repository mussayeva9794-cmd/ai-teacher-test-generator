import { answerText, correctText } from "./answer-format";
import { fitsKey, questionVersions } from "./board-review";
import { shownScore } from "./scoring";
import type { AnalyticsAttempt } from "./analytics";
import type { Question } from "./types";

type StoredRow = NonNullable<NonNullable<AnalyticsAttempt["result"]>["per_question"]>[number];
export type JournalAttempt<T extends StoredRow> = {
  answers: Record<string, unknown>;
  // The problems with this student's own numbers, taken from the link.
  problems?: Record<string, { question: string; answer: string }>;
  result?: { per_question?: T[] } | null;
};
export type JournalRow<T extends StoredRow> = {
  stored: T;
  // The same number as in the test and on the heat map; null once the question is removed from the test.
  number: number | null;
  // The wording this student saw; null when it is not known.
  text: string | null;
  changed: boolean;
  given: string;
  // Empty when the answer earned full marks or the right answer is not known.
  correct: string;
  score: number | null;
};

/** An answer whose question is not known; matching keeps its pairs in an object. */
const plainAnswer = (value: unknown) => value && typeof value === "object" && !Array.isArray(value)
  ? Object.entries(value).map(([left, right]) => `${left} → ${String(right || "—")}`).join("; ") : answerText({ type: "short_answer" } as Question, value);

/**
 * One student's work in the order of the test, whatever order that student got; removed questions come last.
 * `versions` are the fingerprints of the questions as the link gave them: null for an old link without them,
 * undefined while they are not loaded, and then no wording is shown that might be wrong.
 */
export function journalRows<T extends StoredRow>(attempt: JournalAttempt<T>, questions: Question[], versions: Record<string, string> | null | undefined): JournalRow<T>[] {
  const today = versions ? questionVersions(questions) : {};
  const place = new Map(questions.map(({ id }, index) => [id, index]));
  const rows = (attempt.result?.per_question ?? []).map((stored): JournalRow<T> => {
    const { id } = stored;
    const question = questions[place.get(id) ?? -1];
    const value = attempt.answers?.[id];
    const own = attempt.problems?.[id];
    const kept = stored.requires_manual_review ? null : stored.score ?? stored.auto_score ?? null;
    const row = { stored, number: question ? place.get(id)! + 1 : null, given: plainAnswer(value), score: kept };
    if (own) return { ...row, text: own.question, changed: false, correct: (kept ?? 0) >= 1 ? "" : own.answer };
    // Without its own numbers a problem has only a template to show.
    const same = Boolean(question) && versions !== undefined && question.type !== "problem" &&
      (versions ? versions[id] === today[id] : fitsKey(question, attempt, kept));
    if (!same) return { ...row, text: null, changed: Boolean(question) && versions !== undefined, correct: "" };
    const score = shownScore(question, value, stored);
    // An essay keeps the teacher's private notes in place of the right answer.
    const correct = (score ?? 0) >= 1 || question.type === "essay" ? "" : correctText(question);
    return { ...row, text: question.question, changed: false, given: answerText(question, value), score, correct };
  });
  return rows.sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || (a.stored.id < b.stored.id ? -1 : 1));
}
