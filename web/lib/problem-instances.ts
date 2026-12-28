import type { TestVariant } from "./types";
import { personalizedVariant } from "./assessment";
import { correctText } from "./answer-format";

export type StudentProblem = { question: string; answer: string; formula?: string };

/**
 * The problems of a variant with the numbers one student got in the test, so a
 * teacher can check the answer against the student's own task. Uses the same
 * seed as the test page, so the numbers are exactly the ones the student saw.
 */
export function studentProblems(variant: TestVariant, token: string, studentId: string, randomize: boolean): Record<string, StudentProblem> | undefined {
  if (!variant.questions.some((question) => question.type === "problem")) return undefined;
  const mine = personalizedVariant(variant, token, studentId, randomize);
  return Object.fromEntries(mine.questions.filter((question) => question.type === "problem")
    .map((question) => [question.id, { question: question.question, answer: correctText(question), formula: variant.questions.find((item) => item.id === question.id)?.formula }]));
}
