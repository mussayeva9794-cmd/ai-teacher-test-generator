import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { studentVariant } from "../lib/assessment.ts";
import { withProblemNumbers } from "../lib/problem.ts";
import { isValidVariant } from "../lib/question-validation.ts";
import { previewVariant } from "../lib/student-preview.ts";

const hidden = { explanation: "SECRET why", source_reference: "SECRET page", skill_tag: "skill", bloom_level: "knowledge" };
const norms = { five: { spelling: 0, punctuation: 0, total: 0 }, four: { spelling: 2, punctuation: 4, total: 4 }, three: { spelling: 4, punctuation: 7, total: 8 } };
const questions = [
  { ...hidden, id: "choice", type: "multiple_choice", question: "2 + 2?", options: ["3", "4", "5", "6"], correct_answer: "4" },
  { ...hidden, id: "bool", type: "true_false", question: "Water is wet", options: ["True", "False"], correct_answer: "True" },
  { ...hidden, id: "many", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answer: "", correct_answers: ["2", "3"] },
  { ...hidden, id: "short", type: "short_answer", question: "Capital?", correct_answer: "SECRET city" },
  { ...hidden, id: "pairs", type: "matching", question: "Match", correct_answer: "", pairs: [{ left: "A", right: "Zebra" }, { left: "B", right: "Apple" }] },
  { ...hidden, id: "order", type: "ordering", question: "Order", correct_answer: "", items: ["one", "two", "three", "four"] },
  { ...hidden, id: "problem", type: "problem", question: "v = {v}, t = {t}", explanation: "SECRET {v} * {t}", correct_answer: "", formula: "v*t+0", variables: [{ name: "v", min: 2, max: 9 }, { name: "t", min: 2, max: 9 }], unit: "m", tolerance: 1, answer_kind: "number" },
  { ...hidden, id: "dictation", type: "dictation", dictation_mode: "dictation", question: "Write", correct_answer: "SECRET text", grade_norms: norms },
  { ...hidden, id: "copy", type: "dictation", dictation_mode: "copy", question: "Copy", correct_answer: "Text to copy", grade_norms: norms },
  { ...hidden, id: "essay", type: "essay", question: "My summer", correct_answer: "SECRET notes", criteria: [{ name: "Content", points: 5 }], min_words: 50 },
];
const variant = {
  title: "T", instructions: "Do it", questions, source_text: "SECRET material", sources: [{ label: "SECRET book" }],
  assessment: { kind: "sor", rows: [{ task: 1, criterion: "SECRET rubric", descriptor: "SECRET", points: 1 }] },
};
const byId = (result, id) => result.questions.find(question => question.id === id);

test("the preview gives exactly what the server gives students", () => {
  // The fixture must use every field a question can have, or a field added later could slip through unseen.
  const type = readFileSync(new URL("../lib/types.ts", import.meta.url), "utf8").match(/export type Question = \{([\s\S]*?)\n\};/)[1];
  const fields = [...type.matchAll(/^ {2}(\w+)\??:/gm)].map(match => match[1]);
  assert.ok(fields.length > 15);
  assert.deepEqual(fields.filter(field => !questions.some(question => field in question)), []);

  const sorted = result => ({ ...result, questions: result.questions.map(question => ({ ...question, items: question.items && [...question.items].sort() })) });
  const preview = previewVariant(variant, "seed");
  assert.deepEqual(sorted(preview), sorted(studentVariant(withProblemNumbers(variant, "seed"))));
});

test("no answer, explanation or rubric survives in the preview", () => {
  const preview = previewVariant(variant, "seed");
  assert.doesNotMatch(JSON.stringify(preview), /SECRET|correct_answer|explanation|source_reference|formula|variables|assessment|sources/);
  assert.deepEqual(byId(preview, "pairs").pairs, [{ left: "A", right: "" }, { left: "B", right: "" }]);
  assert.deepEqual(byId(preview, "pairs").match_options, ["Apple", "Zebra"]);
  assert.notDeepEqual(byId(preview, "order").items, ["one", "two", "three", "four"]);
  assert.equal(byId(preview, "copy").copy_text, "Text to copy");
  assert.equal(byId(preview, "dictation").copy_text, undefined);
});

test("problems hold numbers that stay the same for the same seed", () => {
  const text = seed => byId(previewVariant(variant, seed), "problem").question;
  assert.match(text("seed"), /^v = \d, t = \d$/);
  assert.equal(text("seed"), text("seed"));
});

test("unfinished questions do not break the preview and the variant is not touched", () => {
  const draft = { ...variant, title: "", instructions: "", questions: [
    { ...questions[0], question: "", options: ["", "", "", ""] },
    { ...questions[4], question: "", pairs: [{ left: "", right: "" }, { left: "A", right: "same" }, { left: "B", right: "same" }] },
    { ...questions[5], items: ["", "one", " ", "one", "two"] },
    { ...questions[5], id: "empty", items: ["", "", ""] },
    { ...questions[6], formula: "", variables: [{ name: "", min: NaN, max: 1 }] },
  ] };
  assert.equal(isValidVariant(draft), false);
  const before = structuredClone(draft);
  const [choice, pairs, order, empty, problem] = previewVariant(draft, "seed").questions;
  assert.deepEqual(choice.options, ["", "", "", ""]);
  assert.deepEqual([pairs.pairs.length, pairs.match_options], [3, ["same"]]);
  assert.deepEqual([...order.items].sort(), ["one", "two"]);
  assert.deepEqual(empty.items, []);
  assert.equal(problem.question, "v = {v}, t = {t}");
  assert.equal("formula" in problem || "variables" in problem, false);
  assert.deepEqual(draft, before);
  assert.deepEqual(previewVariant({ ...variant, questions: [] }, "seed").questions, []);
});
