import { isWrittenType } from "./question-validation";

// The map of a test for the student who is taking it: what has an answer, what is empty and what to return to.
export type MapItem = { id: string; number: number; answered: boolean; marked: boolean };

/** The same rule for the map and for the count of answers above the test. */
export const isAnswered = (answer: unknown) => answer !== undefined && answer !== "";

/** The questions in the order this student sees them. Empty when a map would be no help: one question, or only written works. */
export function questionMap(questions: readonly { id: string; type: string }[], answers: Record<string, unknown>, marked: readonly string[]): MapItem[] {
  if (questions.length < 2 || questions.every(({ type }) => isWrittenType(type))) return [];
  return questions.map(({ id }, i) => ({ id, number: i + 1, answered: isAnswered(answers[id]), marked: marked.includes(id) }));
}

/** What to look at before sending; a question can be in both lists. */
export const leftToCheck = (items: readonly MapItem[]) => ({
  empty: items.filter(({ answered }) => !answered),
  marked: items.filter(({ marked }) => marked),
});
