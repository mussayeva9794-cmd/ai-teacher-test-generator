import { taskKey } from "./mistakes-test";
import { copyPrefix, questionDifficulty } from "./question-difficulty";
import { isWrittenType } from "./question-validation";
import type { Question, TestRow } from "./types";
import { WRITTEN_KINDS, writtenKindLabel } from "./written-work";

// Questions of the teacher's other tests, copied into the open variant.

/** A row of the library list: it comes without the questions. */
export type SourceRow = Omit<TestRow, "variants">;
/** `key` is the same for the same task in any test; `id` tells the difficulty the question had in its own test. */
export type TakenQuestion = { key: string; from: string; id: string; question: Question };

const LANGUAGES = ["russian", "kazakh", "english"] as const;
// The list does not carry the kind of work; every work made on the "Dictation or essay" page has one of these as its topic.
const WRITTEN_TOPICS = new Set(LANGUAGES.flatMap(language => WRITTEN_KINDS.map(kind => writtenKindLabel(kind, language))));

/** The tests to take questions from: not this one, no written works, those in the language of this test first. */
export function sourceTests(tests: readonly SourceRow[], current: Pick<TestRow, "id" | "language">): SourceRow[] {
  const others = tests.filter(({ id, topic }) => id !== current.id && !WRITTEN_TOPICS.has(topic));
  const same = (test: SourceRow) => test.language === current.language;
  return [...others.filter(same), ...others.filter(test => !same(test))];
}

/** What can be taken from each variant, every task once; variants with nothing to take are left out. */
export function sourceQuestions({ id: from, variants }: Pick<TestRow, "id" | "variants">): { variant: string; items: TakenQuestion[] }[] {
  return Object.entries(variants).map(([variant, { questions }]) => {
    const items = questions.filter(({ type }) => !isWrittenType(type))
      .map(question => ({ key: taskKey(question), from, id: `${questionDifficulty(variants, variant, question.id)}-`, question }));
    return { variant, items: [...new Map(items.map(item => [item.key, item])).values()] };
  }).filter(({ items }) => items.length);
}

/** Ticks or unticks a task. The questions of one test stay in its order, whatever order they were ticked in. */
export function toggleTaken(taken: TakenQuestion[], items: TakenQuestion[], key: string): TakenQuestion[] {
  const has = (list: TakenQuestion[], wanted: string) => list.some(item => item.key === wanted);
  const own = new Map(items.filter(item => has(taken, item.key) !== (item.key === key)).map(item => [item.key, item]));
  return [...taken.filter(item => !has(items, item.key)), ...own.values()];
}

/** Independent copies for the target test. The reference points into the material of the old test, so it stays behind. */
export function copyTaken(taken: TakenQuestion[], target: TestRow["variants"], newId: (prefix: string) => string): Question[] {
  return taken.map(({ id, question }) => {
    const { source_reference: _reference, ...copy } = structuredClone(question);
    return { ...copy, id: newId(copyPrefix(target, id)) };
  });
}
