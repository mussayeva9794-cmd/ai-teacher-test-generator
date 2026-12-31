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

/**
 * Ticks or unticks the question on screen. A task ticked before stays the copy the teacher saw then, also when `all`,
 * the questions of this test, holds it again. They follow the order of the test, whatever order they were ticked in.
 */
export function toggleTaken(taken: TakenQuestion[], all: TakenQuestion[], item: TakenQuestion): TakenQuestion[] {
  const held = new Map(taken.map(other => [other.key, other]));
  if (!held.delete(item.key)) held.set(item.key, item);
  const elsewhere = [...held.values()].filter(({ from }) => from !== item.from);
  const here = [...new Set(all.map(({ key }) => key))].flatMap(key => held.get(key) ?? []).filter(({ from }) => from === item.from);
  return [...elsewhere, ...here];
}

/** Independent copies for the target test. The reference points into the material of the old test, so it stays behind. */
export function copyTaken(taken: TakenQuestion[], target: TestRow["variants"], newId: (prefix: string) => string): Question[] {
  return taken.map(({ id, question }) => {
    const { source_reference: _reference, ...copy } = structuredClone(question);
    return { ...copy, id: newId(copyPrefix(target, id)) };
  });
}
