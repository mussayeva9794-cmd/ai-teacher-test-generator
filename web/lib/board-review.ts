import type { HeatRow, QuestionStats } from "./analytics";
import { instantiateProblem } from "./problem";
import { questionProblem } from "./question-validation";
import { normalized } from "./scoring";
import type { Question } from "./types";

export type BoardItem = {
  number: number; graded: number;
  // The analytics average; null when it leaves some answers out, as it always
  // does with short answers that are not an exact match, even after a review.
  average: number | null;
  question: Question;
  // Every student had their own numbers; the board shows one worked example.
  example: boolean;
  // The average includes partly right answers, so it is not a share of students.
  partial: boolean;
};

const PARTIAL_TYPES = ["multiple_select", "matching", "ordering", "dictation"];

/** All but the questions everyone solved, in the order given, those without a percentage last; no essays, whose key is the teacher's private notes. */
export function boardItems(stats: QuestionStats[], questions: Question[], rows: HeatRow[]): BoardItem[] {
  return stats.flatMap((stat) => {
    const question = questions.find((item) => item.id === stat.id);
    if (!question || question.type === "essay" || questionProblem(question)) return [];
    const uncounted = rows.some((row) => row.cells[stat.number - 1] === null);
    if (!uncounted && (stat.average === null || stat.average >= 1)) return [];
    // The percentage would contradict the answer shown. This finds a changed key only when
    // today's right answer is among the frequent wrong ones; other edits go unnoticed.
    if (question.options && stat.wrongAnswers.some((wrong) => isWholeKey(question, wrong.answer))) return [];
    return [{
      number: stat.number, graded: stat.graded, average: uncounted ? null : stat.average, question: instantiateProblem(question, `board:${question.id}`),
      example: question.type === "problem" && Boolean(question.variables?.length), partial: PARTIAL_TYPES.includes(question.type),
    }];
  }).sort((a, b) => Number(a.average === null) - Number(b.average === null));
}

// Analytics joins ticked options with "; " in the order the student saw them. Both
// sides are split the same way, so an option that holds "; " itself still matches.
const parts = (text: string) => text.split("; ").map(normalized).sort().join("\n");

const isWholeKey = (question: Question, answer: string) => question.type === "multiple_select"
  ? parts(answer) === parts((question.correct_answers || []).join("; ")) : isCorrectOption(question, answer);

export function isCorrectOption(question: Question, option: string): boolean {
  const key = question.type === "multiple_select" ? question.correct_answers || [] : [question.correct_answer];
  return key.some((answer) => normalized(answer) === normalized(option));
}
