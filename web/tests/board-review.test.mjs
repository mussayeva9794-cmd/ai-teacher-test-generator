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

const choices = (...args) => board(...args)[0]?.choices;
const given = (id, answers) => answers.map(answer => ({ [id]: answer }));

test("the board counts how many students chose each option, by its text and not its place", () => {
  assert.deepEqual(choices([choice], given("c", ["3", " 3 ", "4", ""])), { counts: [2, 1], answered: 3, unanswered: 1, partial: false });
  const yes = { ...choice, type: "true_false", options: ["True", "False"], correct_answer: "True" };
  assert.deepEqual(choices([yes], given("c", ["false", "True", "True"])).counts, [2, 1]);
  // Each tick counts on its own, so the sum is more than the number of students.
  assert.deepEqual(choices([many], given("m", [["4", "2"], ["2", "4"], ["3"], []])), { counts: [2, 1, 2], answered: 3, unanswered: 1, partial: false });
});

test("options that differ by spaces alone are counted apart", () => {
  const spaced = { ...choice, options: ["a b", "a  b", "c"], correct_answer: "c" };
  assert.deepEqual(choices([spaced], given("c", ["a b", "a  b", "a  b", "c"])).counts, [1, 2, 1]);
  assert.deepEqual(choices([{ ...many, options: spaced.options, correct_answers: ["c"] }], given("m", [["a  b"], ["a  b", "a b"], [" A  B "]])).counts, [2, 2, 0]);
});

test("fewer than three answers are not shown: the class could guess whose they are", () => {
  assert.equal(choices([choice], given("c", ["3", "4", "", ""])), undefined);
  assert.equal(choices([choice], given("c", ["3", "4", "4"])).answered, 3);
});

test("typed answers never reach the board", () => {
  const items = board([open, problem], Array.from({ length: 4 }, () => ({ o: "Rude word", p: "1" })));
  assert.deepEqual(items.map(item => item.choices), [undefined, undefined]);
  assert.ok(!JSON.stringify(items).includes("Rude"));
});

test("only works with exactly this question are counted", () => {
  const works = given("c", ["3", "3", "4"]);
  for (const edit of [{ question: "3 + 1?" }, { options: ["4", "3"] }, { options: ["3", "4", "5"] }, { correct_answer: "3" }])
    assert.equal(choices([choice], works, { today: [{ ...choice, ...edit }] }), undefined, JSON.stringify(edit));
  assert.equal(choices([choice], works, { versioned: false }), undefined, "an old link does not tell what it asked");
  // Three works by a link made before an edit, three after it.
  const attempt = (i, c, asked) => ({ id: `a${i}`, student_name: "S", variant_name: "A", answers: { c }, versions: questionVersions([asked]), percentage: 0,
    result: { per_question: [{ id: "c", score: c === "4" ? 1 : 0, requires_manual_review: false }] } });
  const mixed = [...["3", "3", "4"].map((c, i) => attempt(i, c, choice)), ...["3", "4", "4"].map((c, i) => attempt(i + 3, c, { ...choice, question: "1 + 3?" }))];
  const item = attempts => boardItems(analyzeVariant("A", attempts, [choice]), [choice], attempts)[0];
  assert.deepEqual([item(mixed).changed, item(mixed).choices], [true, { counts: [2, 1], answered: 3, unanswered: 0, partial: true }]);
  // One student with several works is one student, with the newest answer.
  const same = ["4", "3", "3"].map((c, i) => ({ ...attempt(i, c, choice), student_id: "s1" }));
  assert.equal(item(same).choices, undefined);
  const others = ["3", "3"].map((c, i) => ({ ...attempt(i + 3, c, choice), student_id: `s${i + 2}` }));
  assert.deepEqual(item([...same, ...others]).choices, { counts: [2, 1], answered: 3, unanswered: 0, partial: false });
});
