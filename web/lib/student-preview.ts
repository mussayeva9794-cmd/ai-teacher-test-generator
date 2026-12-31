import { withProblemNumbers } from "./problem";
import { scrambledOrder } from "./scramble";
import type { TestVariant } from "./types";

// Lines still being typed: empty ones and repeats are not something a student could move or choose.
const finished = (lines: string[]) => [...new Set(lines.filter((line) => line.trim()))];

/**
 * What students get from a variant, built in the browser from edits that may
 * not be saved yet. Mirrors studentVariant in assessment.ts, which needs the
 * server; tests/student-preview.test.mjs keeps the two alike. Only the
 * starting order of ordering items differs: the real one is a server secret.
 */
export function previewVariant(source: TestVariant, seed: string) {
  const variant = withProblemNumbers(source, seed);
  return {
    title: variant.title,
    instructions: variant.instructions,
    questions: variant.questions.map(({ correct_answer, correct_answers: _answers, explanation: _explanation, source_reference: _source, formula: _formula, variables: _variables, ...question }) => ({
      ...question,
      items: question.items ? scrambledOrder(finished(question.items), question.id) : undefined,
      pairs: question.pairs?.map(({ left }) => ({ left, right: "" })),
      match_options: question.pairs ? finished(question.pairs.map(({ right }) => right)).sort((a, b) => a.localeCompare(b)) : undefined,
      copy_text: question.type === "dictation" && question.dictation_mode === "copy" ? correct_answer : undefined,
    })),
  };
}
