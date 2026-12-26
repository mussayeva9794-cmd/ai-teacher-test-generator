// Working on mistakes in the student's answer review. Pure display logic: nothing is graded here.
import type { ReviewItem } from "./assessment";

/** A graded answer below full score, unanswered ones included. What only the teacher can judge (null) is not a mistake. */
export const isMistake = (item: Pick<ReviewItem, "score">) => item.score !== null && item.score < 1;

/** Safe to congratulate: every single answer is graded and has the full score. */
export const allCorrect = (items: readonly Pick<ReviewItem, "score">[]) => items.length > 0 && items.every(item => item.score !== null && item.score >= 1);

/** Whether the review knows more than the question and the student's own answer: a blank dictation or essay may have nothing to open. */
export const hasSolution = (item: Pick<ReviewItem, "given" | "correct" | "explanation" | "dictation">) =>
  Boolean(item.explanation || (item.dictation ? item.given : item.correct));
