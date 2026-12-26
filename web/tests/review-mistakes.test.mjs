import test from "node:test";
import assert from "node:assert/strict";
import { answerReview, grade } from "../lib/assessment.ts";
import { allCorrect, hasSolution, isMistake } from "../lib/review-mistakes.ts";

const norms = { five: { spelling: 0, punctuation: 0, total: 0 }, four: { spelling: 2, punctuation: 4, total: 4 }, three: { spelling: 4, punctuation: 7, total: 8 } };
// [question, right answer, answers that are mistakes]; a missing answer is a mistake for every type.
const cases = [
  [{ type: "multiple_choice", options: ["3", "4"], correct_answer: "4" }, "4", ["3"]],
  [{ type: "true_false", options: ["Верно", "Неверно"], correct_answer: "Верно" }, "Верно", ["Неверно"]],
  [{ type: "short_answer", correct_answer: "Астана" }, " астана ", []],
  [{ type: "matching", correct_answer: "", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }, { left: "1/3", right: "0,33" }] },
    { "1/2": "0,5", "1/4": "0,25", "1/3": "0,33" }, [{ "1/2": "0,5" }, { "1/2": "0,25" }]],
  [{ type: "multiple_select", correct_answer: "", options: ["2", "3", "4", "5"], correct_answers: ["2", "3", "5"] }, ["5", "3", "2"], [["2", "3"], ["2", "3", "4", "5"]]],
  [{ type: "ordering", correct_answer: "", items: ["a", "b", "c"] }, ["a", "b", "c"], [["a", "c", "b"]]],
  [{ type: "problem", correct_answer: "96", unit: "м", answer_kind: "number", tolerance: 1 }, "96", ["90"]],
  [{ type: "dictation", dictation_mode: "dictation", correct_answer: "Собака бежит.", grade_norms: norms }, "Собака бежит.", ["Сабака бежит."]],
].map(([question, right, wrong], i) => [{ id: `q${i}`, question: "?", explanation: "", skill_tag: "", ...question }, right, wrong]);

function review(question, answer) {
  const variant = { title: "", instructions: "", questions: [question] };
  const answers = answer === undefined ? {} : { [question.id]: answer };
  return answerReview(variant, answers, grade(variant, answers))[0];
}

test("only a graded answer below full score is a mistake, for every question type", () => {
  for (const [question, right, wrong] of cases) {
    assert.equal(isMistake(review(question, right)), false, question.type);
    assert.ok(allCorrect([review(question, right)]), question.type);
    for (const answer of [...wrong, undefined]) assert.equal(isMistake(review(question, answer)), true, `${question.type}: ${JSON.stringify(answer)}`);
    for (const answer of wrong) assert.ok(hasSolution(review(question, answer)), question.type);
  }
});

test("an answer waiting for the teacher is neither a mistake nor a reason to congratulate", () => {
  const right = review(cases[0][0], "4");
  const essay = { id: "e", type: "essay", question: "?", correct_answer: "Заметки учителя", explanation: "", skill_tag: "" };
  for (const pending of [review(cases[2][0], "Алматы"), review(essay, "Мой текст")]) {
    assert.equal(pending.score, null);
    assert.equal(isMistake(pending), false);
    assert.equal(allCorrect([right, pending]), false);
  }
  assert.equal(allCorrect([]), false);
});

test("a dictation with full marks but a marked mistake is neither a mistake nor praised", () => {
  const [dictation, right] = cases[7];
  const lenient = { ...dictation, grade_norms: { ...norms, five: { spelling: 1, punctuation: 1, total: 1 } } };
  const allowed = review(lenient, "Сабака бежит.");
  // The teacher marked the mistake as minor (or ignored it): the counts say less than the student sees.
  const marked = ["minor", "ignored"].map(status => ({ ...review(dictation, right), given: "Сабака бежит.", dictation: { mode: "dictation", reference: right, norms, grade: 5, spelling: 0, punctuation: 0, marks: { 0: status } } }));
  for (const item of [allowed, ...marked]) {
    assert.equal(item.score, 1);
    assert.equal(isMistake(item), false);
    assert.equal(allCorrect([item]), false);
  }
  assert.equal(allCorrect([review(lenient, right)]), true);
});

test("a blank dictation or essay has nothing to open unless the teacher explained it", () => {
  const essay = { id: "e", type: "essay", question: "?", correct_answer: "Заметки учителя", explanation: "", skill_tag: "" };
  for (const question of [cases[7][0], essay]) {
    assert.equal(isMistake(review(question, undefined)), true);
    assert.equal(hasSolution(review(question, undefined)), false);
    assert.equal(hasSolution(review({ ...question, explanation: "Правило" }, undefined)), true);
  }
});
