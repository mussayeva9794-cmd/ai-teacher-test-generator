import type { AnalyticsAttempt, HeatCell, HeatRow, VariantAnalytics } from "./analytics";
import { readDictationRecord } from "./dictation";
import { instantiateProblem } from "./problem";
import { questionProblem } from "./question-validation";
import { questionScore } from "./scoring";
import type { Question } from "./types";

// average: null when some answers have no score of their own or were graded by another key (changed); example: students had their own numbers.
export type BoardItem = { number: number; graded: number; average: number | null; changed: boolean; question: Question; example: boolean };

/** All but the questions everyone solved, hardest first, those without a percentage last; no essays, whose key is the teacher's private notes. */
export function boardItems({ questions: stats, rows }: VariantAnalytics, questions: Question[], attempts: AnalyticsAttempt[]): BoardItem[] {
  const works = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const ids = stats.map((stat) => stat.id);
  return stats.flatMap(({ id, number, graded, average }, column) => {
    const question = questions.find((item) => item.id === id);
    if (!question || question.type === "essay" || questionProblem(question)) return [];
    const changed = rows.some(({ attemptId, cells }) => typeof cells[column] === "number" && !fitsKey(question, works.get(attemptId)!, cells[column]));
    const unscored = rows.filter((row) => row.cells[column] === null);
    if ((average ?? 1) >= 1 && !changed && unscored.every((row) => acceptedAll(row, works.get(row.attemptId)!, ids))) return [];
    return [{
      number, graded, changed, average: changed || unscored.length ? null : average,
      question: instantiateProblem(question, `board:${id}`), example: question.type === "problem" && Boolean(question.variables?.length),
    }];
  }).sort((a, b) => (a.average ?? 2) - (b.average ?? 2));
}

/** Whether today's key gives this answer its score. Dictations are marked by the teacher and problems have numbers per student, so their keys are compared. */
function fitsKey(question: Question, { answers, result, problems }: AnalyticsAttempt, score: number): boolean {
  if (question.type === "problem") return problems?.[question.id]?.formula === question.formula;
  if (question.type !== "dictation") return Math.abs(questionScore(question, answers?.[question.id]) - score) < 1e-9;
  return readDictationRecord(result?.per_question?.find((row) => row.id === question.id)?.dictation)?.reference === question.correct_answer;
}

/** A review stores only the total: it accepts every unscored answer when it is as high as full marks for them would make it, give or take rounding. */
function acceptedAll({ cells, total }: HeatRow, { result }: AnalyticsAttempt, ids: string[]): boolean {
  const points = (share: (cell: HeatCell) => number) =>
    (result?.per_question ?? []).reduce((sum, row) => sum + (row.points ?? 1) * share(cells[ids.indexOf(row.id)]), 0);
  return total !== null && total >= points((cell) => typeof cell === "number" ? cell : 1) / points(() => 1) - 0.005;
}
