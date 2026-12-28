import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { grade, personalizedVariant } from "../lib/assessment.ts";
import { boardItems } from "../lib/board-review.ts";
import { studentProblems } from "../lib/problem-instances.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
const problem = { ...base, id: "p", type: "problem", question: "v = {v}, t = {t}. Path?", explanation: "{v} * {t}", formula: "v*t", variables: [{ name: "v", min: 2, max: 9 }, { name: "t", min: 2, max: 9 }] };
const essay = { ...base, id: "e", type: "essay", question: "My summer", correct_answer: "Private notes", criteria: [{ name: "Content", points: 5 }] };
const dictation = { ...base, id: "d", type: "dictation", dictation_mode: "dictation", question: "Write", correct_answer: "The cat sleeps." };

// Works graded and analysed by the real code. `today` is the test as it is now; `totals`, typed by the teacher, are stored as in the review route.
const board = (questions, works, { today = questions, totals = [] } = {}) => {
  const attempts = works.map((answers, i) => {
    const variant = { title: "T", instructions: "", questions };
    const result = grade(personalizedVariant(variant, "tok", `s${i}`, true), answers);
    if (i in totals) result.per_question = result.per_question.map(row => (
      { ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) }));
    return { id: `a${i}`, student_name: "S", variant_name: "A", answers, result, percentage: totals[i] ?? result.percentage, problems: studentProblems(variant, "tok", `s${i}`, true) };
  });
  return boardItems(analyzeVariant("A", attempts, today), today, attempts);
};
const shown = (...args) => board(...args).map(item => [item.question.id, item.changed ? "changed" : item.average]);

test("the hardest questions come first, solved, removed and broken ones and essays stay off", () => {
  assert.deepEqual(shown([choice, many, open], [{ c: "4", m: ["2"], o: "Astana" }, { o: "astana" }]), [["m", 0.25], ["c", 0.5]]);
  assert.deepEqual(shown([choice, many, essay], [{ e: "Text" }], { today: [{ ...choice, correct_answer: "7" }, essay] }), []);
});

test("results are found by question, not by its number in a test edited later", () => {
  const items = board([choice, open], [{ c: "4", o: "Almaty" }], { today: [{ ...choice, id: "new" }, choice, open] });
  assert.deepEqual(items.map(item => [item.question.id, item.number, item.average]), [["o", 3, null]]);
});

test("a problem becomes one consistent example with its own answer", () => {
  const [{ question, example }] = board([problem], [{}]);
  const [v, t] = question.question.match(/\d+/g).map(Number);
  assert.deepEqual([example, question.correct_answer, question.explanation], [true, String(v * t), `${v} * ${t}`]);
  assert.equal(board([{ ...problem, question: "2 * 3?", formula: "2*3", variables: [] }], [{}])[0].example, false);
});

test("no percentage stands beside an answer the works were not graded by", () => {
  const changed = (question, edit, answers) => shown([question], answers.map(answer => ({ [question.id]: answer })), { today: [{ ...question, ...edit }] });
  assert.deepEqual(changed(choice, { correct_answer: "3" }, ["4", "4"]), [["c", "changed"]]);
  assert.deepEqual(changed(open, { correct_answer: "Almaty" }, ["Astana", ""]), [["o", "changed"]]);
  assert.deepEqual(changed(many, { correct_answers: ["2"] }, [["3", "2"]]), [["m", "changed"]]);
  assert.deepEqual(changed(dictation, { correct_answer: "The dog sleeps." }, ["The cat sleeps."]), [["d", "changed"]]);
  assert.deepEqual(changed(problem, { formula: "v+t+100" }, ["1"]), [["p", "changed"]]);
  assert.deepEqual(changed(problem, {}, ["1"]), [["p", 0]]);
  assert.deepEqual(changed(dictation, {}, ["The cat sleeps.", ""]), [["d", 0.5]]);
  // Options that hold "; " and repeat each other: ticking one is not ticking the other two.
  assert.deepEqual(changed({ ...many, options: ["a; b", "a", "b"], correct_answers: ["a", "b"] }, {}, [["a; b"], ["a", "b"]]), [["m", 0.5]]);
});

test("short answers without a score of their own leave no percentage until all are accepted", () => {
  const works = [{ c: "4", o: "Astana" }, { c: "3", o: "Astana city" }];
  assert.deepEqual(shown([choice, open], works), [["c", 0.5], ["o", null]]);
  assert.deepEqual(shown([choice, open], works, { totals: { 1: 0 } }), [["c", 0.5], ["o", null]]);
  assert.deepEqual(shown([choice, open], works, { totals: { 1: 50 } }), [["c", 0.5]]);
  assert.deepEqual(shown([open], [{ o: "Astana" }, { o: "" }]), [["o", 0.5]]);
});
