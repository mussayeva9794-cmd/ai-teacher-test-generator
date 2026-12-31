import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { grade, personalizedVariant } from "../lib/assessment.ts";
import { questionVersions } from "../lib/board-review.ts";
import { journalRows } from "../lib/journal.ts";
import { studentProblems } from "../lib/problem-instances.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const pairs = { ...base, id: "x", type: "matching", question: "Sounds?", pairs: [{ left: "cat", right: "meow" }, { left: "dog", right: "woof" }] };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
const problem = { ...base, id: "p", type: "problem", question: "v = {v}, t = {t}. Path?", formula: "v*t", unit: "m", variables: [{ name: "v", min: 2, max: 9 }, { name: "t", min: 2, max: 9 }] };
const essay = { ...base, id: "e", type: "essay", question: "My summer", correct_answer: "Private notes", criteria: [{ name: "Content", points: 5 }] };
const all = [choice, many, pairs, open, problem, essay];

const work = (questions, student, answers) => {
  const variant = { title: "T", instructions: "", questions };
  return { id: student, student_name: student, variant_name: "A", answers, problems: studentProblems(variant, "tok", student, true), result: grade(personalizedVariant(variant, "tok", student, true), answers) };
};
// What the review route stores once the teacher has set the total by hand.
const reviewed = attempt => ({ ...attempt, result: { ...attempt.result, per_question: attempt.result.per_question.map(row => (
  { ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) })) } });

test("students with different shuffled orders get the numbers of the test and of the heat map", () => {
  const works = ["s1", "s2", "s3", "s4"].map(student => work(all, student, { c: "4" }));
  assert.ok(new Set(works.map(({ result }) => result.per_question.map(row => row.id).join())).size > 1, "the stored orders differ");
  const heat = analyzeVariant("A", works, all).questions.map(({ id, number }) => [id, number]);
  for (const attempt of works) {
    const rows = journalRows(attempt, all, questionVersions(all));
    assert.deepEqual(rows.map(row => [row.stored.id, row.number]), heat);
    assert.deepEqual(rows.map(row => row.text).filter((_, i) => i !== 4), ["2 + 2?", "Primes?", "Sounds?", "Capital?", "My summer"]);
  }
});

test("the right answer is given for wrong, partial, blank and waiting answers, not for right ones", () => {
  const rows = journalRows(work(all, "s1", { c: "4", m: ["2"], x: { cat: "meow" }, o: "Almaty", e: "Text" }), all, questionVersions(all));
  assert.deepEqual(rows.map(({ given, correct, score }) => [given, correct, score]).filter((_, i) => i !== 4), [
    ["4", "", 1], ["2", "2; 3", 0.5], ["cat → meow; dog → —", "cat → meow; dog → woof", 0.5],
    ["Almaty", "Astana", null], ["Text", "", null],
  ]);
  const [blank] = journalRows(work([choice], "s1", {}), [choice], questionVersions([choice]));
  assert.deepEqual([blank.given, blank.correct, blank.score], ["", "4", 0]);
});

test("each student's problem has their own numbers and answer, also after the problem was edited", () => {
  const today = [{ ...problem, question: "New {v}", formula: "v+t" }];
  const texts = ["s1", "s2", "s3"].map(student => {
    const attempt = work([problem], student, { p: "0" });
    const [row] = journalRows(attempt, today, questionVersions([problem]));
    const [v, t] = row.text.match(/\d+/g).map(Number);
    assert.deepEqual([row.correct, row.changed, row.number], [`${v * t} m`, false, 1]);
    return row.text;
  });
  assert.ok(new Set(texts).size > 1);
  // Never the template with {names}.
  const [row] = journalRows({ ...work([problem], "s1", { p: "0" }), problems: undefined }, [problem], questionVersions([problem]));
  assert.deepEqual([row.text, row.correct], [null, ""]);
});

test("an edited question keeps its number but not its wording; a removed one has neither and comes last", () => {
  const attempt = work([open, choice, pairs, many], "s1", { c: "4", x: { cat: "woof", dog: "" }, m: ["2"] });
  const today = [many, { ...choice, question: "2 + 3?" }, { ...pairs, pairs: [{ left: "cow", right: "moo" }, { left: "duck", right: "quack" }] }];
  const rows = journalRows(attempt, today, questionVersions([open, choice, pairs, many]));
  assert.deepEqual(rows.map(({ stored, number, text, changed, given, correct }) => [stored.id, number, text, changed, given, correct]), [
    ["m", 1, "Primes?", false, "2", "2; 3"], ["c", 2, null, true, "4", ""], ["x", 3, null, true, "cat → woof; dog → —", ""], ["o", null, null, false, "", ""],
  ]);
});

test("without fingerprints today's wording is shown as unsure, unless the score proves an edit", () => {
  const attempt = work([choice, open], "s1", { c: "4", o: "Almaty" });
  const today = [{ ...choice, correct_answer: "3" }, { ...open, question: "Largest city?", correct_answer: "Shymkent" }];
  const brief = (questions, versions) => journalRows(attempt, questions, versions).map(row => [row.text, row.changed, row.unsure, row.correct]);
  assert.deepEqual(brief([choice, open], null), [["2 + 2?", false, true, ""], ["Capital?", false, true, "Astana"]]);
  assert.deepEqual(brief(today, null), [[null, true, false, ""], ["Largest city?", false, true, "Shymkent"]]);
  // Fingerprints without this question tell as little as none.
  assert.deepEqual(brief([choice, open], questionVersions([choice])), [["2 + 2?", false, false, ""], ["Capital?", false, true, "Astana"]]);
  assert.deepEqual(brief([choice, open], undefined), [[null, false, false, ""], [null, false, false, ""]]);
});

test("a possibly edited question neither scores an old review again nor renames the answered pairs", () => {
  const attempt = work([choice, pairs], "s1", { c: "4", x: { cat: "woof", dog: "" } });
  attempt.result.per_question = attempt.result.per_question.map(row => ({ ...row, score: null }));
  const [first, second] = journalRows(attempt, [choice, { ...pairs, pairs: [{ left: "cow", right: "moo" }, { left: "duck", right: "quack" }] }], null);
  assert.deepEqual([first.score, second.given], [null, "cat → woof; dog → —"]);
  assert.equal(journalRows(attempt, [choice], questionVersions([choice]))[0].score, 1);
});

test("a problem with the student's own numbers is certain even on an old link", () => {
  const [row] = journalRows(work([problem], "s1", { p: "0" }), [problem], null);
  assert.deepEqual([row.unsure, row.changed], [false, false]);
});

test("after a manual review the automatic verdicts stay and the reviewed answer has none", () => {
  const rows = journalRows(reviewed(work([choice, many, open], "s1", { c: "3", m: ["2", "3"], o: "Almaty" })), [choice, many, open], questionVersions([choice, many, open]));
  assert.deepEqual(rows.map(({ score, correct }) => [score, correct]), [[0, "4"], [1, ""], [null, "Astana"]]);
});

test("a work without stored questions gives no rows", () => {
  assert.deepEqual(journalRows({ answers: {}, result: null }, [choice], null), []);
});
