import type { QuestionStats } from "./analytics";
import { instantiateProblem } from "./problem";
import { questionProblem } from "./question-validation";
import { normalized } from "./scoring";
import type { Question } from "./types";

export type BoardItem = {
  stat: QuestionStats & { average: number };
  question: Question;
  // Every student had their own numbers; the board shows one worked example.
  example: boolean;
  // The average includes partly right answers, so it is not a share of students.
  partial: boolean;
};

const PARTIAL_TYPES = ["multiple_select", "matching", "ordering", "dictation"];

/**
 * The questions worth going through with the class, in the order given: graded
 * at least once and not solved by everyone. Left out are questions removed or
 * broken since, and essays, whose key holds the teacher's private notes.
 */
export function boardItems(stats: QuestionStats[], questions: Question[]): BoardItem[] {
  return stats.flatMap((stat) => {
    const question = questions.find((item) => item.id === stat.id);
    if (!question || stat.average === null || stat.average >= 1 || question.type === "essay" || questionProblem(question)) return [];
    // The key was changed after grading: the percentage would contradict the answer shown.
    if (question.options && stat.wrongAnswers.some((wrong) => isCorrectOption(question, wrong.answer))) return [];
    return [{
      stat: { ...stat, average: stat.average },
      question: instantiateProblem(question, `board:${question.id}`),
      example: question.type === "problem" && Boolean(question.variables?.length),
      partial: PARTIAL_TYPES.includes(question.type),
    }];
  });
}

export function isCorrectOption(question: Question, option: string): boolean {
  const key = question.type === "multiple_select" ? question.correct_answers || [] : [question.correct_answer];
  return key.some((answer) => normalized(answer) === normalized(option));
}
