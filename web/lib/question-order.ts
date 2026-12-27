import type { TestVariant } from "./types";

// Moving and copying questions in the teacher's editor. The functions change the
// given variant in place, like every other edit there. Rows of the СОР/СОЧ table
// name questions by position, so they follow their questions.

/** The most questions and table rows a variant may hold (see isValidVariant). */
export const MAX_QUESTIONS = 50;
const MAX_ROWS = 60;

/** Swaps the question with its neighbour above (-1) or below (1). */
export function moveQuestion(variant: TestVariant, index: number, step: -1 | 1) {
  const { questions, assessment } = variant;
  const target = index + step;
  if (!questions[index] || !questions[target]) return;
  [questions[index], questions[target]] = [questions[target], questions[index]];
  if (!assessment) return;
  assessment.rows = assessment.rows
    .map(row => row.task === index + 1 ? { ...row, task: target + 1 } : row.task === target + 1 ? { ...row, task: index + 1 } : row)
    .sort((a, b) => a.task - b.task);
}

/**
 * Puts an independent copy right after the question. The copy takes over the
 * criterion, descriptor and points: a question without a row would leave the
 * table stale, and then no points of the variant count.
 */
export function duplicateQuestion(variant: TestVariant, index: number, id: string) {
  const { questions, assessment } = variant;
  if (!questions[index] || questions.length >= MAX_QUESTIONS) return;
  questions.splice(index + 1, 0, { ...structuredClone(questions[index]), id });
  if (!assessment) return;
  const task = index + 1;
  // A row pushed past the last possible question can never describe one.
  const rows = assessment.rows.map(row => row.task > task ? { ...row, task: row.task + 1 } : row).filter(row => row.task <= MAX_QUESTIONS);
  const copies = rows.filter(row => row.task === task).map(row => ({ ...row, task: task + 1 }));
  assessment.rows = (rows.length + copies.length <= MAX_ROWS ? [...rows, ...copies] : rows).sort((a, b) => a.task - b.task);
}
