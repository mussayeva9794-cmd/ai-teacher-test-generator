import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { questionVersions } from "../lib/board-review.ts";
import { compareClasses } from "../lib/class-compare.ts";
import { classReport } from "../lib/class-report.ts";
import { makeVariants } from "../lib/make-variants.ts";

const question = (id, text = `Вопрос ${id}`) => ({ id, type: "multiple_choice", question: text, options: ["да", "нет", "не знаю"], correct_answer: "да", explanation: "", skill_tag: "" });
const variant = (...questions) => ({ title: "", instructions: "", questions });
const classes = [{ id: "c2", name: "7Б" }, { id: "c1", name: "7А" }, { id: "c3", name: "10А" }];
const links = [{ id: "l1", class_id: "c1" }, { id: "l2", class_id: "c2" }, { id: "l3", class_id: "c3" }, { id: "open", class_id: null }];
const q = [question("q1"), question("q2"), question("q3")];
const A = { "Variant A": variant(...q) };

let serial = 0;
/** One work; null is an answer that waits for the teacher. */
const work = (link_id, scores, extra = {}, questions = q) => ({
  id: `w${++serial}`, link_id, student_name: "Ученик", student_email: null, variant_name: "Variant A", submitted_at: "2026-10-26T09:00:00Z",
  percentage: scores.includes(null) ? null : scores.reduce((a, b) => a + b, 0) / scores.length * 100,
  answers: Object.fromEntries(questions.map(({ id }, i) => [id, scores[i] ? "да" : "нет"])),
  result: { per_question: questions.map(({ id }, i) => ({ id, skill_tag: "", score: scores[i] ?? 0, requires_manual_review: scores[i] === null })) },
  versions: questionVersions(questions), ...extra,
});
/** n works, the first right[i] of them right in question i. */
const group = (link, n, right, extra, questions) => Array.from({ length: n }, (_, k) => work(link, right.map(count => Number(k < count)), extra, questions));
const compare = (variants, works, rows = classes, shared = links) => compareClasses(variants, works, shared, rows);
const brief = list => list.map(({ number, gap, repeat }) => [number, gap, repeat]);

test("differences come biggest first with the class to repeat; what is hard for everyone stands apart", () => {
  const data = compare(A, [...group("l1", 20, [20, 6, 18]), ...group("l2", 20, [10, 5, 2])]);
  assert.deepEqual(data.classes.map(({ name, works, checked }) => [name, works, checked]), [["7А", 20, 20], ["7Б", 20, 20]]);
  assert.deepEqual(brief(data.differ), [[3, 80, ["7Б"]], [1, 50, ["7Б"]]]);
  assert.deepEqual(brief(data.everywhere), [[2, 0, ["7А", "7Б"]]]);
  assert.deepEqual(data.differ[0].classes.map(({ name, percent }) => [name, percent]), [["7А", 90], ["7Б", 10]]);
  assert.deepEqual([data.judged, data.apart, data.outside, data.questions.length], [true, false, 0, 3]);
});

test("the figures agree with the class analytics and the results summary", () => {
  const first = [...group("l1", 7, [5, 2, 1]), work("l1", [1, null, 0])], second = group("l2", 3, [2, 1, 1]);
  const data = compare(A, [...first, ...second]);
  for (const [i, own] of [first, second].entries()) {
    const stats = analyzeVariant("Variant A", own, q).questions;
    assert.deepEqual(data.questions.map(({ classes: rows }) => [rows[i].percent, rows[i].graded]), stats.map(({ average, graded }) => [Math.round(average * 100), graded]));
    assert.equal(data.classes[i].average, classReport({ title: "", variants: A }, own).average);
  }
  assert.deepEqual(data.classes.map(({ works, checked }) => [works, checked]), [[8, 7], [3, 3]]);
});

test("two classes with checked works are needed", () => {
  assert.equal(compare(A, group("l1", 9, [9, 9, 9])), null);
  assert.equal(compare(A, [...group("l1", 9, [9, 9, 9]), work("l2", [1, 1, null])]), null, "nothing checked in the second class");
  assert.equal(compare(A, [...group("l1", 9, [9, 9, 9]), ...group("open", 9, [0, 0, 0])]), null, "the other works have no class");
  const three = compare(A, [...group("l1", 1, [1, 1, 1]), ...group("l2", 1, [1, 1, 1]), work("l3", [1, 1, null])]);
  assert.deepEqual(three.classes.map(({ name, average }) => [name, average]), [["7А", 100], ["7Б", 100], ["10А", null]]);
});

test("small classes are shown and never called weaker", () => {
  const data = compare(A, [...group("l1", 20, [20, 20, 0]), ...group("l2", 4, [0, 0, 0])]);
  assert.deepEqual(data.questions[0].classes.map(({ percent, few }) => [percent, few]), [[100, false], [0, true]]);
  assert.deepEqual([data.differ, data.everywhere, data.judged], [[], [], false]);
});

test("the fewer the works, the bigger the difference has to be", () => {
  const gap = (n, a, b) => compare(A, [...group("l1", n, [a, n, n]), ...group("l2", n, [b, n, n])]).differ.length;
  assert.equal(gap(5, 4, 2), 0, "two students of five may be chance");
  assert.equal(gap(5, 5, 2), 1);
  assert.equal(gap(30, 30, 24), 1, "20 points between whole classes");
  assert.equal(gap(30, 30, 25), 0);
  assert.equal(compare(A, [...group("l1", 5, [4, 5, 5]), ...group("l2", 5, [2, 5, 5])]).judged, true, "enough to say there is no clear difference");
});

test("with several classes each one behind the best is named, and a small class does not decide", () => {
  const all = [...group("l1", 20, [20, 8, 20]), ...group("l2", 20, [9, 8, 20]), ...group("l3", 20, [8, 20, 20])];
  assert.deepEqual(brief(compare(A, all).differ), [[1, 60, ["7Б", "10А"]], [2, 60, ["7А", "7Б"]]]);
  const small = compare(A, [...group("l1", 20, [8, 20, 20]), ...group("l2", 20, [8, 20, 20]), ...group("l3", 2, [2, 2, 2])]);
  assert.deepEqual([small.differ, small.everywhere], [[], []], "100% in the small class: not hard for everyone");
});

test("answers without a score are left out, and a few scored ones do not speak for the class", () => {
  const waiting = Array.from({ length: 15 }, () => work("l2", [1, null, 1]));
  const data = compare(A, [...group("l1", 20, [20, 20, 20]), ...group("l2", 6, [6, 0, 6]), ...waiting]);
  const [, second] = data.questions[1].classes;
  assert.deepEqual([second.percent, second.graded, second.taken, second.few], [0, 6, 21, true]);
  assert.deepEqual(data.differ, []);
  const unscored = compare(A, [...group("l1", 6, [6, 6, 6]), ...Array.from({ length: 6 }, () => work("l2", [1, null, 1], { percentage: 70 }))]);
  assert.equal(unscored.questions[1].classes[1].percent, null, "never taken for zero");
});

test("two links of one class are one class, works without a class or of an unknown one are only counted", () => {
  const more = [...links, { id: "l1b", class_id: "c1" }, { id: "gone", class_id: "deleted" }];
  const works = [...group("l1", 3, [3, 3, 3]), ...group("l1b", 4, [4, 4, 0]), ...group("l2", 6, [6, 6, 6]), ...group("open", 2, [0, 0, 0]), ...group("gone", 1, [0, 0, 0]), ...group("unknown", 1, [0, 0, 0])];
  const data = compare(A, works, classes, more);
  assert.deepEqual(data.classes.map(({ name, works: n }) => [name, n]), [["7А", 7], ["7Б", 6]]);
  assert.equal(data.outside, 4);
  assert.deepEqual(data.questions[2].classes.map(({ percent, graded }) => [percent, graded]), [[43, 7], [100, 6]]);
});

test("different questions under the same id in two variants are never mixed", () => {
  const b = ["q1", "q2", "q3"].map(id => question(id, `Другой ${id}`)), two = { ...A, "Variant B": variant(...b) };
  const onB = { variant_name: "Variant B" };
  const data = compare(two, [...group("l1", 9, [9, 9, 9]), ...group("l2", 9, [0, 0, 0], onB, b)]);
  assert.deepEqual([data.questions, data.apart, data.classes.map(row => row.average)], [[], true, [100, 0]]);
  // Both classes wrote both variants: each variant is compared on its own.
  const mixed = compare(two, ["l1", "l2"].flatMap(link => [...group(link, 9, [9, 9, 9]), ...group(link, 9, [link === "l1" ? 9 : 0, 9, 9], onB, b)]));
  assert.deepEqual([mixed.questions.length, mixed.apart], [6, false]);
  assert.deepEqual(mixed.differ.map(({ variant: name, number, text }) => [name, number, text]), [["Variant B", 1, "Другой q1"]]);
});

test("variants made by shuffling share their questions", () => {
  const made = makeVariants(variant(...q)), b = made["Variant B"].questions;
  const right = b.map(({ question: text }) => text === "Вопрос q2" ? 1 : 9);
  const data = compare(made, [...group("l1", 9, [9, 9, 9]), ...group("l2", 9, right, { variant_name: "Variant B" }, b)]);
  assert.deepEqual([data.questions.length, data.apart], [3, false]);
  assert.deepEqual(data.differ.map(({ text, variant: name, number, also, repeat }) => [text, name, number, also.length, repeat]), [["Вопрос q2", "Variant A", 2, 1, ["7Б"]]]);
});

test("an edited question is compared only between works that had the same version", () => {
  const old = [q[0], question("q2", "Прежний текст"), q[2]];
  const between = compare(A, [...group("l1", 9, [9, 9, 9], {}, old), ...group("l2", 9, [9, 0, 9])]);
  assert.deepEqual([between.questions.map(({ number }) => number), between.apart, between.differ], [[1, 3], true, []]);
  const after = compare(A, [...group("l1", 9, [9, 9, 9], {}, old), ...group("l2", 9, [9, 0, 9], {}, old)]);
  assert.deepEqual(after.differ.map(({ number, text }) => [number, text]), [[2, ""]], "both had the old one: compared, without today's wording");
  const removed = compare({ "Variant A": variant(q[0], q[2]) }, [...group("l1", 9, [9, 9, 9]), ...group("l2", 9, [9, 0, 9])]);
  assert.deepEqual(removed.differ.map(({ number, text }) => [number, text]), [[3, ""]], "a removed question is numbered last, as in the analytics");
  const unversioned = compare(A, [...group("l1", 9, [9, 9, 9], { versions: undefined }), ...group("l2", 9, [9, 9, 9])]);
  assert.equal(unversioned.questions.length, 3);
});

test("a work of one question has only the average", () => {
  const one = [question("q1")];
  const data = compare({ "Variant A": variant(...one) }, [...group("l1", 9, [9], {}, one), ...group("l2", 9, [0], {}, one)]);
  assert.deepEqual([data.questions, data.apart, data.classes.length], [[], false, 2]);
});
