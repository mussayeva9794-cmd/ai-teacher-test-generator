// Questions for a warm-up at the start of a lesson, taken from the tests behind the weakest topics of a class.

import { boardQuestions, type BoardQuestion } from "./board-review";
import { topicKey, type ClassTopic } from "./class-topics";
import { taskKey } from "./mistakes-test";
import type { TestRow } from "./types";

export const WARM_UP_SIZE = 5;
/** Every test is a request of its own. */
export const WARM_UP_TESTS = 6;

type Topic = Pick<ClassTopic, "name" | "hard">;

// A question that sends the student to a text or a picture, which the board does not have. Wording alone tells, so a doubtful one is left out;
// a long question probably holds its text itself.
const MATERIAL = new RegExp([
  String.raw`(?<!\p{L})(?:в|во|из|по|к|на|согласно|прочита\p{L}+|рассмотри\p{L}*)\s+(?:\p{L}+\s+)?(?:текст|отрыв|рисун|картин|схем|диаграмм|график|карт(?:а|е|у|ы|ой)(?!\p{L}))`,
  String.raw`(?<!\p{L})по\s+(?:\p{L}+\s+)?таблиц`,
  String.raw`(?<!\p{L})(?:мәтін|үзінді|сурет|сызба|диаграмма|кесте|карта|график)(?:(?:[дт]е|да|[дт]егі|дағы|[ндт]ен|дан)(?!\p{L})|\p{L}{0,3}\s+(?:бойынша|қара|оқы))`,
  String.raw`(?<!\p{L})(?:according to|in|from|read|on|see|look at)\s+(?:the|this)\s+(?:\p{L}+\s+)?(?:text|passage|extract|picture|figure|diagram|chart|graph|map)(?!\p{L})`,
].join("|"), "iu");
const OWN_TEXT = 250;
const needsMaterial = (text: string) => text.length < OWN_TEXT && MATERIAL.test(text);

/** One from each list in turn: the first of every list, then the second of every list, and so on. */
function inTurn<T>(lists: T[][]): T[] {
  return Array.from({ length: Math.max(0, ...lists.map((list) => list.length)) }, (_, i) => lists.flatMap((list) => list.slice(i, i + 1))).flat();
}

/** The few tests to load, beginning with those where the weakest topics went worst. topics: weakest first. */
export function warmUpTests(topics: Topic[]): string[] {
  return [...new Set(inTurn(topics.map(({ hard = [] }) => [...new Set(hard.map(([test]) => test))])))].slice(0, WARM_UP_TESTS);
}

/**
 * Everything suitable in the loaded tests, in sets for one warm-up each: the topics take turns, weakest first, and within a topic the questions
 * the class lost most on come first. Each task appears once. The same topics and tests always give the same sets.
 */
export function warmUpSets(topics: Topic[], tests: Pick<TestRow, "id" | "variants">[]): BoardQuestion[][] {
  const seen = new Set<string>();
  const all = tests.flatMap(({ id, variants }) => Object.values(variants ?? {}).flatMap((variant) => {
    const questions = Array.isArray(variant?.questions) ? variant.questions.filter(Boolean) : [];
    return boardQuestions(questions).items.filter(({ question }) => !needsMaterial(question.question)).map(({ number, question }) => (
      // A problem is compared as it was written, not by its example numbers.
      { test: id, question, key: taskKey(questions[number - 1]), topic: topicKey(String(question.skill_tag ?? "")) }));
  }));
  const queue = inTurn(topics.map(({ name, hard = [] }) => {
    const place = (test: string, id: string) => (hard.findIndex((ref) => ref[0] === test && ref[1] === id) + 1) || Infinity;
    return all.filter(({ topic }) => topic === topicKey(name)).map((item) => ({ ...item, name, place: place(item.test, item.question.id) }))
      .sort((a, b) => a.place === b.place ? 0 : a.place - b.place)
      .filter(({ key }) => !seen.has(key) && seen.add(key));
  }));
  return Array.from({ length: Math.ceil(queue.length / WARM_UP_SIZE) }, (_, set) => queue.slice(set * WARM_UP_SIZE, (set + 1) * WARM_UP_SIZE)
    .map(({ question, name }, i) => ({ number: i + 1, question, topic: name })));
}
