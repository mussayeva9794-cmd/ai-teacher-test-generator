import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { grade, personalizedVariant } from "../lib/assessment.ts";
import { boardItems, boardQuestions, questionVersions } from "../lib/board-review.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
const problem = { ...base, id: "p", type: "problem", question: "v = {v}, t = {t}. Path?", explanation: "{v} * {t}", formula: "v*t", variables: [{ name: "v", min: 2, max: 9 }, { name: "t", min: 2, max: 9 }] };
const essay = { ...base, id: "e", type: "essay", question: "My summer", correct_answer: "Private notes", criteria: [{ name: "Content", points: 5 }] };
const dictation = { ...base, id: "d", type: "dictation", dictation_mode: "dictation", question: "Write", correct_answer: "The cat sleeps." };

// Works graded and analysed by the real code. `today` is the test as it is now; `totals`, typed by the teacher, are stored as in the review route.
const board = (questions, works, { today = questions, totals = [], assessment, versioned = true } = {}) => {
  const attempts = works.map((answers, i) => {
    const result = grade(personalizedVariant({ title: "T", instructions: "", questions, assessment }, "tok", `s${i}`, true), answers);
    if (i in totals) result.per_question = result.per_question.map(row => (
      { ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) }));
    return { id: `a${i}`, student_name: "S", variant_name: "A", answers, result, percentage: totals[i] ?? result.percentage, versions: versioned ? questionVersions(questions) : undefined };
  });
  return boardItems(analyzeVariant("A", attempts, today), today, attempts);
};
const shown = (...args) => board(...args).map(item => [item.question.id, item.changed ? "changed" : item.percent]);

test("the hardest questions come first, solved, removed and broken ones and essays stay off", () => {
  assert.deepEqual(shown([choice, many, open], [{ c: "4", m: ["2"], o: "Astana" }, { o: "astana" }]), [["m", 25], ["c", 50]]);
  assert.deepEqual(shown([choice, many, essay], [{ e: "Text" }], { today: [{ ...choice, correct_answer: "7" }, essay] }), []);
});

test("results are found by question, not by its number in a test edited later", () => {
  const items = board([choice, open], [{ c: "4", o: "Almaty" }], { today: [{ ...choice, id: "new" }, choice, open] });
  assert.deepEqual(items.map(item => [item.question.id, item.number, item.percent]), [["o", 3, null]]);
});

test("a problem becomes one consistent example with its own answer", () => {
  const [{ question, example }] = board([problem], [{}]);
  const [v, t] = question.question.match(/\d+/g).map(Number);
  assert.deepEqual([example, question.correct_answer, question.explanation], [true, String(v * t), `${v} * ${t}`]);
  assert.equal(board([{ ...problem, question: "2 * 3?", formula: "2*3", variables: [] }], [{}])[0].example, false);
});

test("no percentage stands beside a question or an answer the works were not given", () => {
  const changed = (question, edit, answers) => shown([question], answers.map(answer => ({ [question.id]: answer })), { today: [{ ...question, ...edit }] });
  assert.deepEqual(changed(choice, { correct_answer: "3" }, ["4", "4"]), [["c", "changed"]]);
  assert.deepEqual(changed(open, { correct_answer: "Almaty" }, ["Astana", ""]), [["o", "changed"]]);
  assert.deepEqual(changed(dictation, { correct_answer: "The dog sleeps." }, ["The cat sleeps.", ""]), [["d", "changed"]]);
  assert.deepEqual(changed(problem, { formula: "v+t+100" }, ["1"]), [["p", "changed"]]);
  // Rewritten under the same id: wrong before and wrong by the new key too.
  assert.deepEqual(changed(choice, { question: "Capital of France?", options: ["Paris", "Rome"], correct_answer: "Paris" }, ["3"]), [["c", "changed"]]);
  assert.deepEqual(changed(choice, { question: "3 + 1?" }, ["3", "4"]), [["c", "changed"]]);
  // Unknown versions, from links older than the stored ones, still compare scores.
  assert.deepEqual(shown([choice], [{ c: "4" }], { today: [{ ...choice, correct_answer: "3" }], versioned: false }), [["c", "changed"]]);
  assert.deepEqual(changed(problem, { tolerance: undefined, explanation: "New" }, ["1"]), [["p", 0]]);
  const { type, ...rest } = dictation;
  assert.deepEqual(questionVersions([{ ...rest, type }]), questionVersions([dictation]), "the order of keys does not matter");
  // Options that hold "; " and repeat each other: ticking one is not ticking the other two.
  assert.deepEqual(changed({ ...many, options: ["a; b", "a", "b"], correct_answers: ["a", "b"] }, {}, [["a; b"], ["a", "b"]]), [["m", 50]]);
});

test("short answers without a score of their own leave no percentage until all are accepted", () => {
  const works = [{ c: "4", o: "Astana" }, { c: "3", o: "Astana city" }];
  assert.deepEqual(shown([choice, open], works), [["c", 50], ["o", null]]);
  assert.deepEqual(shown([choice, open], works, { totals: { 1: 0 } }), [["c", 50], ["o", null]]);
  assert.deepEqual(shown([choice, open], works, { totals: { 1: 50 } }), [["c", 50]]);
  assert.deepEqual(shown([open], [{ o: "Astana" }, { o: "" }]), [["o", 50]]);
  // Worth 0 points in the table: a total of 100 does not tell whether it was accepted.
  const rows = [{ task: 1, points: 5 }, { task: 2, points: 0 }];
  assert.deepEqual(shown([choice, open], [{ c: "4", o: "Almaty" }], { totals: [100], assessment: { rows } }), [["o", null]]);
});

test("a question with a mistake never shows 100%", () => {
  assert.deepEqual(shown([choice], Array.from({ length: 300 }, (_, i) => ({ c: i ? "4" : "3" }))), [["c", 99]]);
});

test("the whole test goes on the board in its own order, without written and unfinished questions", () => {
  const source = [open, essay, choice, { ...choice, id: "blank", question: " " }, { ...many, id: "nokey", correct_answers: [] }, dictation, problem];
  const before = structuredClone(source);
  const { items, skipped } = boardQuestions(source);
  assert.deepEqual(items.map(item => [item.number, item.question.id]), [[1, "o"], [3, "c"], [7, "p"]]);
  assert.deepEqual(skipped, [2, 4, 5, 6]);
  // Nothing about results, and the numbers of a problem agree with its answer.
  assert.deepEqual(Object.keys(items[0]), ["number", "question"]);
  const [v, t] = items[2].question.question.match(/\d+/g).map(Number);
  assert.equal(items[2].question.correct_answer, String(v * t));
  assert.deepEqual(source, before, "the edited test is left alone");
  assert.deepEqual(boardQuestions(source), { items, skipped }, "the numbers stay the same from one drawing to the next");
});

test("a test of written or unfinished questions alone, or an empty one, has nothing for the board", () => {
  assert.deepEqual(boardQuestions([essay, dictation, { ...open, correct_answer: "" }]), { items: [], skipped: [1, 2, 3] });
  assert.deepEqual(boardQuestions([]), { items: [], skipped: [] });
});

const split = (...args) => board(...args).map(item => item.split && [item.split.options.map(option => option.count), item.split.unanswered, item.split.of]);

test("each option shows how many students chose it, and how many gave no answer", () => {
  // Options reach students shuffled, so an answer is found by its text, as the grader does.
  const [{ split: found }] = board([choice], [{ c: "3" }, { c: " 3 " }, { c: "4" }, {}, { c: "" }, { c: null }]);
  assert.deepEqual(found, { options: [{ count: 2, percent: 33 }, { count: 1, percent: 17 }], unanswered: 3, of: 6 });
  const statement = { ...base, id: "t", type: "true_false", question: "0 is even", options: ["True", "False"], correct_answer: "True" };
  assert.deepEqual(split([statement], [{ t: "False" }, { t: "False" }, { t: "True" }]), [[[1, 2], 0, 3]]);
  const formula = { ...choice, options: ["$\\frac{1}{2}$", "$\\frac{1}{3}$"], correct_answer: "$\\frac{1}{2}$" };
  assert.deepEqual(split([formula], [{ c: "$\\frac{1}{3}$" }]), [[[0, 1], 0, 1]]);
});

test("a student who ticked several options counts once for each of them", () => {
  const [{ split: found }] = board([many], [{ m: ["2", "3"] }, { m: ["4", "2", "2"] }, { m: ["4"] }, { m: [] }]);
  assert.deepEqual(found, { options: [{ count: 2, percent: 50 }, { count: 1, percent: 25 }, { count: 2, percent: 50 }], unanswered: 1, of: 4 });
});

test("rounding never turns one student into nobody or all but one into everybody", () => {
  const works = Array.from({ length: 300 }, (_, i) => ({ c: i ? "3" : "4" }));
  assert.deepEqual(board([choice], works)[0].split.options, [{ count: 299, percent: 99 }, { count: 1, percent: 1 }]);
  assert.deepEqual(board([choice], [{ c: "3" }])[0].split.options.map(option => option.percent), [100, 0]);
});

test("typed answers, pairs, orders and problems are not counted on the board", () => {
  const pairs = { ...base, id: "x", type: "matching", question: "Match", pairs: [{ left: "a", right: "1" }, { left: "b", right: "2" }] };
  const order = { ...base, id: "y", type: "ordering", question: "Order", items: ["1", "2", "3"] };
  const items = board([open, problem, pairs, order, dictation], [{ o: "Rude Name", p: "1", x: { a: "2" }, y: ["3", "2", "1"], d: "Rude Name" }]);
  assert.equal(items.length, 5);
  assert.ok(items.every(item => item.split === undefined));
  assert.doesNotMatch(JSON.stringify(items), /Rude Name/);
});

test("answers to another version of the question are not counted", () => {
  const today = edit => ({ today: [{ ...choice, ...edit }] });
  assert.deepEqual(split([choice], [{ c: "3" }], today({ question: "3 + 1?" })), [undefined]);
  assert.deepEqual(split([choice], [{ c: "3" }], today({ options: ["4", "3"] })), [undefined]);
  // A link too old to tell its version: the chosen option is gone, though the right answer is still the same.
  const old = { ...today({ options: ["4", "5"] }), versioned: false };
  assert.equal(board([choice], [{ c: "3" }], old)[0].changed, false);
  assert.deepEqual(split([choice], [{ c: "3" }], old), [undefined]);
});

test("only the students of this variant who were given the question are counted", () => {
  const work = (id, variant_name, questions, answers) => ({ id, student_name: "S", variant_name, answers, versions: questionVersions(questions),
    result: grade(personalizedVariant({ title: "T", instructions: "", questions }, "tok", id, true), answers) });
  const attempts = [work("1", "A", [choice, many], { c: "3", m: ["2"] }), work("2", "A", [many], { m: ["4"] }), work("3", "B", [choice], { c: "3" })];
  const items = boardItems(analyzeVariant("A", attempts, [choice, many]), [choice, many], attempts);
  assert.deepEqual(Object.fromEntries(items.map(item => [item.question.id, [item.split.options.map(option => option.count), item.split.of]])), { c: [[1, 0], 1], m: [[1, 0, 1], 2] });
});

test("a total typed by the teacher does not hide how the class answered", () => {
  assert.deepEqual(split([choice], [{ c: "3" }, { c: "4" }], { totals: { 0: 80 } }), [[[1, 1], 0, 2]]);
});
