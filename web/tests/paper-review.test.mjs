import test from "node:test";
import assert from "node:assert/strict";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { makeVariants } from "../lib/make-variants.ts";
import { mistakesTest, readQuestionRefs } from "../lib/mistakes-test.ts";
import { hardestRows, isOutdated, MAX_STUDENTS, noTally, paperBoard, paperMistakes, paperRows, paperTopics, readTally, solvedPercent, wholeNumber, writeTally } from "../lib/paper-review.ts";
import { withProblemNumbers } from "../lib/problem.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = (id, question, skill_tag = "") => ({ ...base, id, type: "multiple_choice", question, options: ["yes", "no", "maybe"], correct_answer: "yes", skill_tag });
const essay = { ...base, id: "e", type: "essay", question: "My summer", criteria: [{ name: "Content", points: 5 }] };
const problem = { ...base, id: "p", type: "problem", question: "v = {v}", formula: "v*2", variables: [{ name: "v", min: 2, max: 900 }] };
const of = (...questions) => ({ title: "T", instructions: "", questions });
/** Rows with these counts, by question id. */
const counted = (variant, students, wrong, name = "Variant A") => {
  const keys = Object.fromEntries(paperRows(name, variant, noTally).map(row => [row.question.id, row.key]));
  return paperRows(name, variant, { students, wrong: Object.fromEntries(Object.entries(wrong).map(([id, n]) => [keys[id], n])) });
};
const three = of(choice("a", "One?", "Fractions"), choice("b", "Two?", "Angles"), choice("c", "Three?", " fractions "));

test("questions keep their printed numbers and the hardest come first, without those everyone solved", () => {
  const rows = counted(of(choice("a", "One?"), essay, choice("b", "Two?"), choice("c", "Three?")), 20, { a: 2, c: 15 });
  assert.deepEqual(rows.map(({ number, wrong }) => [number, wrong]), [[1, 2], [3, 0], [4, 15]]);
  assert.deepEqual(hardestRows(rows).map(row => [row.number, solvedPercent(row)]), [[4, 25], [1, 90]]);
  assert.deepEqual(paperBoard(rows).map(({ number, graded, percent, changed }) => [number, graded, percent, changed]), [[4, 20, 25, false], [1, 20, 90, false]]);
});

test("one mistake is never rounded to 100%, and one right answer never to 0%", () => {
  assert.deepEqual([[300, 1], [300, 299], [3, 3], [3, 0]].map(([students, wrong]) => solvedPercent({ students, wrong })), [99, 1, 0, 100]);
});

test("a problem is shown with the numbers that were printed", () => {
  const [row] = counted(of(problem), 5, { p: 1 });
  assert.equal(row.question.question, withProblemNumbers(of(problem), "print:Variant A").questions[0].question);
  assert.doesNotMatch(row.question.question, /\{/);
  assert.equal(paperBoard([row])[0].question.correct_answer, String(Number(row.question.question.slice(4)) * 2));
});

test("no more mistakes than students, and typing the number of students anew loses nothing", () => {
  const [{ key }] = paperRows("Variant A", three, noTally);
  const wrongOf = students => paperRows("Variant A", three, { students, wrong: { [key]: 12 } })[0].wrong;
  assert.deepEqual([25, 2, 0, 25].map(wrongOf), [12, 2, 0, 12]);
  assert.deepEqual([["", 25], ["07", 25], ["70", 25], ["1a2", 25], ["-3", 25], ["9".repeat(400), MAX_STUDENTS]].map(args => wholeNumber(...args)), [0, 7, 25, 12, 3, MAX_STUDENTS]);
});

test("a count stays with its question when others move, and never lands on an edited one", () => {
  const [a, b] = paperRows("Variant A", three, noTally);
  const tally = { students: 20, wrong: { [a.key]: 4, [b.key]: 9 } };
  const moved = paperRows("Variant A", of(three.questions[1], three.questions[0]), tally);
  assert.deepEqual(moved.map(row => row.wrong), [9, 4]);
  assert.equal(isOutdated(moved, tally), false);
  const edited = paperRows("Variant A", of({ ...three.questions[0], question: "Other?" }, three.questions[1]), tally);
  assert.deepEqual(edited.map(row => row.wrong), [0, 9]);
  assert.equal(isOutdated(edited, tally), true);
  // A question removed without mistakes takes nothing away.
  assert.equal(isOutdated([a], { students: 20, wrong: { [a.key]: 4, [b.key]: 0 } }), false);
});

test("topics come weakest first over all variants, and only when they say something", () => {
  const rows = [...counted(three, 10, { a: 5, b: 8 }), ...counted(three, 30, { a: 30 }, "Variant B"), ...counted(three, 0, {}, "Variant C")];
  assert.deepEqual(paperTopics(rows), { topics: [{ name: "Fractions", percent: 56 }, { name: "Angles", percent: 80 }], unlabelled: false });
  assert.deepEqual(paperTopics(counted(of(choice("a", "One?", "Fractions"), choice("b", "Two?")), 10, { a: 5 })), { topics: [{ name: "Fractions", percent: 50 }], unlabelled: true });
  for (const same of [of(choice("a", "One?", "x"), choice("b", "Two?", "X")), of(choice("a", "One?"), choice("b", "Two?"))]) assert.deepEqual(paperTopics(counted(same, 10, { a: 5 })).topics, []);
  assert.deepEqual(paperTopics(counted(three, 0, {})).topics, []);
});

test("the new test takes each task of shuffled variants once, hardest first, and the route accepts it", () => {
  const variants = makeVariants(of(...Array.from({ length: 6 }, (_, i) => choice(`q${i}`, `Question ${i}?`))));
  const names = Object.keys(variants);
  assert.equal(names.length, 4);
  // In each variant five of ten miss the first task and two the third, wherever they stand.
  const rows = names.flatMap(name => {
    const idOf = text => variants[name].questions.find(question => question.question === text).id;
    return counted(variants[name], 10, { [idOf("Question 2?")]: 2, [idOf("Question 0?")]: 5 }, name);
  });
  const refs = paperMistakes(rows);
  assert.equal(readQuestionRefs(refs), refs);
  assert.deepEqual(mistakesTest({ title: "T", language: "russian", variants }, refs).variants["Variant A"].questions.map(question => question.question), ["Question 0?", "Question 2?"]);
  assert.deepEqual(paperMistakes(counted(three, 10, {})), []);
});

test("numbers are kept for each test and variant apart, and unreadable or blocked storage is survived", t => {
  const stored = new Map();
  const storage = { getItem: key => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value), removeItem: key => void stored.delete(key) };
  globalThis.window = { localStorage: storage };
  t.after(() => { delete globalThis.window; });
  const tally = { students: 20, wrong: { "a:1": 3 } };
  assert.equal(writeTally("t1", "Variant A", tally), true);
  assert.deepEqual([readTally("t1", "Variant A"), readTally("t1", "Variant B"), readTally("t2", "Variant A")], [tally, noTally, noTally]);
  const [key] = stored.keys();
  for (const broken of ["{", "null", "[]", '{"students":5}', '{"students":-1,"wrong":{}}', '{"students":5,"wrong":{"a:1":"9"}}', '{"students":1e9,"wrong":{}}']) {
    stored.set(key, broken);
    assert.equal(readTally("t1", "Variant A"), noTally, broken);
  }
  assert.equal(writeTally("t1", "Variant A", noTally), true);
  assert.equal(stored.size, 0);
  globalThis.window = { get localStorage() { throw new Error("blocked"); } };
  assert.equal(readTally("t1", "Variant A"), noTally);
  assert.equal(writeTally("t1", "Variant A", tally), false);
});

test("the texts read right in every language", () => {
  for (const locale of ["ru", "kk", "en"]) {
    const { solved, plus, minus, count } = dictionaries[locale].paper;
    assert.match(solved(15, 20, 75), /15.*20|20.*15/);
    assert.equal(new Set([plus, minus, count].map(text => text(3))).size, 3);
  }
  assert.equal(dictionaries.ru.paper.plus(3), "Добавить ошибку, вопрос 3");
});
