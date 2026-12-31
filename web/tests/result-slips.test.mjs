import test from "node:test";
import assert from "node:assert/strict";
import { grade } from "../lib/assessment.ts";
import { dictationRecord } from "../lib/dictation.ts";
import { dictationNorms } from "../lib/scoring.ts";
import { questionVersions } from "../lib/board-review.ts";
import { DETAILED, resultSlips, shorten } from "../lib/result-slips.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4", skill_tag: "Sums" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"], skill_tag: "Primes" };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana", skill_tag: "Cities" };
const last = { ...choice, id: "l", question: "1 + 1?", options: ["2", "3"], correct_answer: "2", skill_tag: " sums " };
const essay = { ...base, id: "e", type: "essay", question: "My summer", correct_answer: "Private notes", skill_tag: "Writing" };
const all = [choice, many, open, last];

const work = (questions, answers, more = {}) => {
  const result = grade({ title: "T", instructions: "", questions }, answers);
  return { id: "s1", student_name: "Aru", variant_name: "A", submitted_at: "2026-10-24T09:00:00Z", answers, percentage: result.percentage, result, versions: questionVersions(questions), ...more };
};
// What the review route stores once the teacher has set the total by hand.
const reviewed = (attempt, percentage) => ({ ...attempt, percentage, result: { ...attempt.result, manually_reviewed_by: "t", per_question_scoring: "unscored", per_question: attempt.result.per_question.map(row => (
  { ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) })) } });
const slip = (attempt, questions = all) => resultSlips([attempt], { A: { title: "", instructions: "", questions } })[0];

test("a slip lists wrong, partial and blank answers with the right ones, and each topic once", () => {
  const result = slip(work(all, { c: "3", m: ["2"], l: "3" }));
  assert.deepEqual(result.mistakes.map(({ number, text, given, correct, score }) => [number, text, given, correct, score]), [
    [1, "2 + 2?", "3", "4", 0], [2, "Primes?", "2", "2; 3", 0.5], [3, "Capital?", "", "Astana", 0], [4, "1 + 1?", "3", "2", 0],
  ]);
  assert.deepEqual(result.topics, ["Sums", "Primes", "Cities"]);
  assert.deepEqual([result.percentage, result.points, result.allRight], [12.5, { earned: 0.5, max: 4 }, false]);
});

test("matching left untouched is no answer", () => {
  const pairs = { ...base, id: "x", type: "matching", question: "Sounds?", pairs: [{ left: "cat", right: "meow" }, { left: "dog", right: "woof" }] };
  assert.deepEqual([{}, { cat: "" }, { cat: "woof" }].map(x => slip(work([pairs], { x }), [pairs]).mistakes[0].given), ["", "", "cat → woof; dog → —"]);
});

test("a work without mistakes gets the kind line and no topics", () => {
  const result = slip(work(all, { c: "4", m: ["2", "3"], o: "astana", l: "2" }));
  assert.deepEqual([result.allRight, result.mistakes, result.topics, result.points], [true, [], [], { earned: 4, max: 4 }]);
});

test("an unchecked answer is named as waiting, never as a mistake, and there is no score yet", () => {
  const result = slip(work(all, { c: "4", m: ["2", "3"], o: "Almaty", l: "2" }));
  assert.deepEqual([result.percentage, result.points, result.waiting, result.mistakes, result.topics, result.allRight], [null, null, [{ number: 3, text: "Capital?" }], [], [], false]);
});

test("after the teacher's review the stored total stands, without points or a verdict on the judged answer", () => {
  const attempt = work(all, { c: "3", m: ["2", "3"], o: "Almaty", l: "2" });
  const result = slip(reviewed(attempt, 70));
  assert.deepEqual([result.percentage, result.points, result.waiting, result.inTotal, result.mistakes.map(row => row.number), result.byHand], [70, null, [], [{ number: 3, text: "Capital?" }], [1], true]);
  const full = slip(reviewed(attempt, 100));
  assert.deepEqual([full.allRight, full.mistakes, full.inTotal, full.topics], [true, [], [], []]);
  // Reviews saved before auto_score existed keep no marks: they are not graded again here.
  const old = reviewed(attempt, 70);
  old.result.per_question = old.result.per_question.map(({ auto_score, ...row }) => row);
  assert.deepEqual([slip(old).mistakes, slip(old).inTotal.map(row => row.number)], [[], [1, 2, 3, 4]]);
});

test("points follow the stored table and are left out when they do not give the stored percentage", () => {
  const attempt = work([choice, last], { c: "4", l: "3" });
  attempt.result.per_question[0].points = 3;
  attempt.result.per_question[1].points = 1;
  assert.deepEqual(slip({ ...attempt, percentage: 75 }).points, { earned: 3, max: 4 });
  assert.equal(slip({ ...attempt, percentage: 50 }).points, null);
});

test("an edited or removed question shows neither today's wording nor today's answer", () => {
  const attempt = work(all, { c: "3", m: ["2"], o: "", l: "3" });
  const [first, removed] = [slip(attempt, [{ ...choice, question: "3 + 3?", options: ["3", "6"], correct_answer: "6" }]).mistakes].flatMap(rows => [rows[0], rows.at(-1)]);
  assert.deepEqual([first.number, first.text, first.correct, first.given, first.changed], [1, null, "", "3", true]);
  assert.deepEqual([removed.number, removed.text, removed.correct], [null, null, ""]);
  assert.equal(slip({ ...attempt, versions: undefined }).unsure, true);
  assert.equal(slip(attempt).unsure, false);
});

test("the text of a dictation and the notes of an essay are not printed", () => {
  const dictation = { ...base, id: "d", type: "dictation", question: "Write", correct_answer: "The long secret text.", dictation_mode: "dictation" };
  const [first, second] = slip(work([dictation, essay], { d: "The lng secret text." }), [dictation, essay]).mistakes;
  assert.deepEqual([first.correct, first.dictation.spelling, second.given, second.correct], ["", 1, "", ""]);
});

test("a dictation or an essay is never said to have no mistakes", () => {
  const dictation = { ...base, id: "d", type: "dictation", question: "Write", correct_answer: "One two three.", dictation_mode: "dictation" };
  const lenient = { ...dictation, grade_norms: { ...dictationNorms(dictation), five: { spelling: 1, punctuation: 1, total: 1 } } };
  const allowed = work([lenient], { d: "One two thre." });
  assert.deepEqual([allowed.result.per_question[0].dictation.spelling, allowed.percentage, slip(allowed, [lenient]).allRight], [1, 100, false]);

  const minor = work([dictation], { d: "One two thre." });
  const { record, score } = dictationRecord(dictation.correct_answer, minor.answers.d, "dictation", dictationNorms(dictation), { 0: "minor" });
  Object.assign(minor.result.per_question[0], { score, dictation: record });
  assert.deepEqual([record.spelling, score, slip({ ...minor, percentage: 100 }, [dictation]).allRight], [0, 1, false]);
  assert.equal(slip(reviewed(work([essay], { e: "Text" }), 100), [essay]).allRight, false);
});

test("a chosen answer is never cut, however long; typed text is, also with a dollar sign", () => {
  const name = (side, i) => `${side}${i} ${"y".repeat(38)}`;
  const pairs = { ...base, id: "x", type: "matching", question: "Match", pairs: [1, 2, 3, 4, 5, 6].map(i => ({ left: name("L", i), right: name("R", i) })) };
  const given = Object.fromEntries(pairs.pairs.map(({ left, right }, i) => [left, i === 5 ? name("R", 1) : right]));
  const [row] = slip(work([pairs], { x: given }), [pairs]).mistakes;
  assert.ok(row.given.endsWith(name("R", 1)));
  assert.ok(row.correct.endsWith(name("R", 6)));

  const attempt = work([open], { o: `It costs 5$ ${"z".repeat(300)}` });
  Object.assign(attempt.result.per_question[0], { score: 0, requires_manual_review: false });
  assert.equal(slip(attempt, [open]).mistakes[0].given, `It costs 5$ ${"z".repeat(148)}…`);
});

test("a number without a certain wording is explained", () => {
  const attempt = work(all, { c: "4", m: ["2", "3"], o: "Almaty", l: "2" });
  assert.equal(slip(attempt).numbersOnly, false);
  for (const result of [slip(attempt, [choice, many, { ...open, question: "New?" }, last]), slip({ ...attempt, versions: undefined })]) {
    assert.deepEqual([result.waiting, result.numbersOnly], [[{ number: 3, text: null }], true]);
  }
});

test("a long list of mistakes is cut to numbers, a long text never inside a formula", () => {
  const questions = Array.from({ length: DETAILED + 3 }, (_, i) => ({ ...choice, id: `q${i}`, question: "x".repeat(500), skill_tag: `T${i}` }));
  const result = slip(work(questions, {}), questions);
  assert.equal(result.mistakes.length, DETAILED);
  assert.equal(result.mistakes[0].text, `${"x".repeat(240)}…`);
  assert.deepEqual(result.more.map(row => row.number), [11, 12, 13]);
  assert.equal(result.more[0].text, `${"x".repeat(60)}…`);
  assert.equal(result.topics.length, DETAILED + 3);
  assert.equal(shorten("Find $\\frac{1}{2}$ now", 10), "Find…");
  assert.equal(shorten("$\\frac{1}{2}$ now", 5), "$\\frac{1}{2}$ now");
  assert.equal(shorten("short", 5), "short");
});

test("slips go by name, and only namesakes carry their email", () => {
  const person = (id, student_name, student_email) => work([choice], { c: "4" }, { id, student_name, student_email });
  const slips = resultSlips([person("1", "Самал", "a@x.kz"), person("2", "Әсел", "b@x.kz"), person("3", "самал", "c@x.kz"), person("4", "Болат", "d@x.kz")], { A: { title: "", instructions: "", questions: [choice] } });
  assert.deepEqual(slips.map(({ id }) => id).slice(0, 2), ["2", "4"]);
  assert.deepEqual(Object.fromEntries(slips.map(({ id, email }) => [id, email])), { 1: "a@x.kz", 2: null, 3: "c@x.kz", 4: null });
});
