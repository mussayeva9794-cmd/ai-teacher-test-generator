import test from "node:test";
import assert from "node:assert/strict";
import { duplicateQuestion, MAX_QUESTIONS, moveQuestion } from "../lib/question-order.ts";
import { isValidVariant } from "../lib/question-validation.ts";
import { questionPoints } from "../lib/rubric.ts";

const make = (count, rows = true) => ({
  title: "Тест", instructions: "",
  questions: Array.from({ length: count }, (_, i) => ({ id: `q${i + 1}`, type: "multiple_choice", question: `Вопрос ${i + 1}?`, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag: "" })),
  ...(rows ? { assessment: { kind: "sor", rows: Array.from({ length: count }, (_, i) => ({ task: i + 1, criterion: `критерий q${i + 1}`, descriptor: "", points: i % 10 + 1 })) } } : {}),
});
const ids = variant => variant.questions.map(question => question.id);
// Which question every criterion describes, in table order.
const links = variant => variant.assessment.rows.map(row => `${row.criterion} > ${variant.questions[row.task - 1].id}`);

test("moving swaps neighbours and every criterion stays with its question", () => {
  const variant = make(3);
  const before = structuredClone(variant);
  moveQuestion(variant, 2, -1);
  assert.deepEqual(ids(variant), ["q1", "q3", "q2"]);
  assert.deepEqual(links(variant), ["критерий q1 > q1", "критерий q3 > q3", "критерий q2 > q2"]);
  assert.deepEqual([...questionPoints(variant)], [["q1", 1], ["q3", 3], ["q2", 2]]);
  assert.ok(isValidVariant(variant));
  // Moving back leaves nothing to save.
  moveQuestion(variant, 1, 1);
  assert.equal(JSON.stringify(variant), JSON.stringify(before));
});

test("the first question cannot go up and the last cannot go down", () => {
  const variant = make(2);
  moveQuestion(variant, 0, -1);
  moveQuestion(variant, 1, 1);
  assert.deepEqual(variant, make(2));
});

test("a copy follows the original with its own id, content and table row", () => {
  const variant = make(3);
  duplicateQuestion(variant, 1, "manual-new");
  assert.deepEqual(ids(variant), ["q1", "q2", "manual-new", "q3"]);
  assert.deepEqual(links(variant), ["критерий q1 > q1", "критерий q2 > q2", "критерий q2 > manual-new", "критерий q3 > q3"]);
  assert.deepEqual([...questionPoints(variant).values()], [1, 2, 2, 3]);
  assert.ok(isValidVariant(variant));

  variant.questions[2].options[0] = "изменено";
  variant.assessment.rows[2].points = 9;
  assert.equal(variant.questions[1].options[0], "да");
  assert.equal(variant.assessment.rows[1].points, 2);
});

test("without a table only the questions change", () => {
  const variant = make(2, false);
  duplicateQuestion(variant, 0, "manual-new");
  moveQuestion(variant, 0, 1);
  assert.deepEqual(ids(variant), ["manual-new", "q1", "q2"]);
  assert.equal("assessment" in variant, false);
});

test("a variant at the limit stays valid and gets no more copies", () => {
  const variant = make(MAX_QUESTIONS - 1);
  duplicateQuestion(variant, 0, "manual-1");
  assert.equal(variant.questions.length, MAX_QUESTIONS);
  assert.ok(isValidVariant(variant));
  duplicateQuestion(variant, 0, "manual-2");
  assert.equal(variant.questions.length, MAX_QUESTIONS);

  // Leftover rows of a stale or crowded table never make the save fail.
  const stale = make(2);
  stale.assessment.rows.push({ task: 50, criterion: "", descriptor: "", points: 1 });
  duplicateQuestion(stale, 0, "manual-3");
  assert.ok(isValidVariant(stale));
  const crowded = make(2);
  crowded.assessment.rows = Array.from({ length: 60 }, () => ({ task: 1, criterion: "", descriptor: "", points: 1 }));
  duplicateQuestion(crowded, 0, "manual-4");
  assert.ok(isValidVariant(crowded));
});
