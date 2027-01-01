import test from "node:test";
import assert from "node:assert/strict";
import { grade, personalizedVariant } from "../lib/assessment.ts";
import { questionVersions } from "../lib/board-review.ts";
import { leftOut, mistakeSheets, needNoSheet, sheetKey, sheetName } from "../lib/mistake-sheets.ts";
import { mixedChoices, matchChoices, scrambledItems } from "../lib/print-sheet.ts";
import { studentProblems } from "../lib/problem-instances.ts";
import { resultSlips } from "../lib/result-slips.ts";

const base = { explanation: "Because", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
const pairs = { ...base, id: "p", type: "matching", question: "Match", pairs: [{ left: "1", right: "a" }, { left: "2", right: "b" }, { left: "3", right: "c" }] };
const problem = { ...base, id: "x", type: "problem", question: "{a} km in {t} h. Speed?", variables: [{ name: "a", min: 10, max: 900 }, { name: "t", min: 2, max: 9 }], formula: "a/t", unit: "km/h" };
const all = [choice, many, open, pairs];

const variantOf = (questions) => ({ title: "", instructions: "", questions });
const work = (questions, answers, more = {}) => {
  const result = grade(variantOf(questions), answers);
  return { id: more.student_name ?? "s1", student_name: "Aru", variant_name: "A", submitted_at: "2026-10-24T09:00:00Z", answers, percentage: result.percentage, result, versions: questionVersions(questions), ...more };
};
const make = (works, questions = all) => mistakeSheets(works, { A: variantOf(questions) });
const numbers = (sheet) => sheet.tasks.map(({ number }) => number);
const good = { c: "4", m: ["2", "3"], o: "astana", p: { 1: "a", 2: "b", 3: "c" } };

test("a sheet has the wrong, partly right and blank answers only, under their numbers in the test", () => {
  const [sheet] = make([work(all, { ...good, c: "3", m: ["2"], o: "" })]);
  assert.deepEqual([numbers(sheet), sheet.left, sheet.clean, sheet.unscored], [[1, 2, 3], [], false, false]);
  assert.deepEqual(sheet.tasks.map(({ question }) => question.question), ["2 + 2?", "Primes?", "Capital?"]);
});

test("a work with full marks gives no sheet and is named as such", () => {
  const [sheet] = make([work(all, good)]);
  assert.deepEqual([sheet.tasks, sheet.clean], [[], true]);
  // A work whose marks are missing is not praised.
  assert.equal(make([work(all, good, { result: null })])[0].clean, false);
});

test("an answer that awaits the teacher is neither a mistake nor full marks", () => {
  const [sheet] = make([work(all, { ...good, o: "Almaty" })]);
  assert.deepEqual([sheet.tasks, sheet.left, sheet.unscored, sheet.clean], [[], [], true, false]);
});

test("after a review by hand the automatic marks count, unless the teacher gave full marks", () => {
  const graded = work(all, { ...good, c: "3", o: "Almaty" });
  const per_question = graded.result.per_question.map((row) => ({ ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) }));
  const reviewed = (percentage) => make([{ ...graded, percentage, result: { ...graded.result, manually_reviewed_by: "t", per_question_scoring: "unscored", per_question } }])[0];
  assert.deepEqual([numbers(reviewed(60)), reviewed(60).unscored], [[1], true]);
  assert.deepEqual([numbers(reviewed(100)), reviewed(100).clean], [[], true]);
});

test("the sheets and the result slips agree on the works, their order and the mistakes", () => {
  const works = [work(all, {}, { student_name: "Самал" }), work(all, { ...good, c: "3" }, { student_name: "Әсел" }),
    work(all, good, { student_name: "Болат", id: "b1", student_email: "b1@x.kz" }), work(all, { c: "4" }, { student_name: "Болат", id: "b2", student_email: "b2@x.kz" })];
  const view = ({ id, email }) => [id, email];
  const slips = resultSlips(works, { A: variantOf(all) }), sheets = make(works);
  assert.deepEqual(sheets.map(view), slips.map(view));
  assert.deepEqual(sheets.map(numbers), slips.map(({ mistakes }) => mistakes.map(({ number }) => number)));
  assert.deepEqual(sheets.filter(({ email }) => email).map(sheetName), ["Болат (b1@x.kz)", "Болат (b2@x.kz)"]);
});

test("a student who gets a sheet for one work is not said to need none for another", () => {
  const taken = (id, student_name, student_email, answers) => work(all, answers, { id, student_name, student_email });
  const sheets = make([
    taken("1", "Болат", "b@x.kz", { ...good, c: "3" }), taken("2", "болат ", "b@x.kz", good), // two links, one student
    taken("3", "Самал", "s1@x.kz", { ...good, c: "3" }), taken("4", "Самал", "s2@x.kz", good), // namesakes
    taken("5", "Ким", null, { ...good, c: "3" }), taken("6", "Ким", null, good), // nothing tells they are one person
    taken("7", "Дана", "d@x.kz", good),
  ]);
  assert.deepEqual(sheets.filter(({ tasks }) => tasks.length).map(({ id }) => id).sort(), ["1", "3", "5"]);
  assert.deepEqual(needNoSheet(sheets).map(({ id }) => id).sort(), ["4", "6", "7"]);
});

test("edited, removed and uncertain questions are left out and listed once", () => {
  const wrong = [work(all, {}, { student_name: "A" }), work(all, {}, { student_name: "B" })];
  const edited = make(wrong, [{ ...choice, question: "3 + 3?" }, many, { ...open, correct_answer: "Nur-Sultan" }]);
  assert.deepEqual(edited.map(numbers), [[2], [2]]);
  assert.deepEqual(leftOut(edited), [{ variant: "A", numbers: [1, 3, null] }]);
  const old = make([work(all, {}, { versions: undefined })]);
  assert.deepEqual([old[0].tasks, old[0].left], [[], [1, 2, 3, 4]]);
  assert.deepEqual(leftOut(make([work(all, {})])), []);
});

test("a problem has the student's own numbers; filled into a text that may be edited they are not printed", () => {
  const taken = (student_name) => {
    const own = personalizedVariant(variantOf([problem]), "token", student_name, true);
    return work(own.questions, { x: "-1" }, { student_name, versions: questionVersions([problem]), problems: studentProblems(variantOf([problem]), "token", student_name, true) });
  };
  const works = [taken("Aru"), taken("Dana")];
  const sheets = make(works, [problem]);
  sheets.forEach((sheet, i) => assert.equal(sheet.tasks[0].question.question, works[i].problems.x.question));
  assert.notEqual(works[0].problems.x.question, works[1].problems.x.question);
  assert.deepEqual(sheetKey(sheets, "AB")[0].rows, [{ number: 1, answers: works.map((item) => ({ answer: item.problems.x.answer, names: [item.student_name] })) }]);
  assert.deepEqual(make([{ ...works[0], versions: undefined }], [problem])[0], { ...sheets[0], tasks: [], left: [1] });
  assert.deepEqual(make([works[0]], [{ ...problem, question: "New {a} {t}" }])[0].left, [1]);
});

test("matching choices never stand in the right order, and stay the same each time", () => {
  assert.deepEqual(matchChoices(pairs), ["a", "b", "c"]);
  for (const id of ["p", "q", "r", "s"]) {
    const mixed = mixedChoices({ ...pairs, id });
    assert.notDeepEqual(mixed, ["a", "b", "c"]);
    assert.deepEqual([...mixed].sort(), ["a", "b", "c"]);
    assert.deepEqual(mixedChoices({ ...pairs, id }), mixed);
  }
  const apart = { ...pairs, pairs: [{ left: "1", right: "b" }, { left: "2", right: "a" }] };
  assert.deepEqual(mixedChoices(apart), ["a", "b"]);
});

test("the key names the letters and places that are printed, each question once", () => {
  const order = { ...base, id: "r", type: "ordering", question: "Order", items: ["one", "two", "three"] };
  const notes = { ...base, id: "e", type: "essay", question: "Essay" };
  const questions = [pairs, order, choice, notes];
  const [{ variant, rows }] = sheetKey(make([work(questions, {}, { student_name: "A" }), work(questions, { c: "4" }, { student_name: "B" })], questions), "ABC");
  assert.equal(variant, "A");
  assert.deepEqual(rows.map(({ number, answers }) => [number, answers.length]), [[1, 1], [2, 1], [3, 1]]);
  const mixed = mixedChoices(pairs);
  assert.equal(rows[0].answers[0].answer, ["a", "b", "c"].map((right, i) => `${i + 1} — ${"ABC"[mixed.indexOf(right)]}`).join(", "));
  assert.equal(rows[1].answers[0].answer, scrambledItems(order).map((item) => order.items.indexOf(item) + 1).join(", "));
  assert.equal(rows[2].answers[0].answer, "B) 4");
});
