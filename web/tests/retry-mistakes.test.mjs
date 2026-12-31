import test from "node:test";
import assert from "node:assert/strict";
import { answerReview, grade, studentVariant } from "../lib/assessment.ts";
import { checkRetry, nextMark, retryQuestion } from "../lib/retry-mistakes.ts";

const matching = { "1/2": "0,5", "1/4": "0,25" };
// [question, the wrong answer that was submitted, the right one, another wrong one, type read back from the texts alone]
const cases = [
  [{ type: "multiple_choice", options: ["Астана", "Алматы", "Шымкент"], correct_answer: "Астана" }, "Алматы", "Астана", "Шымкент", "short_answer"],
  [{ type: "true_false", options: ["Верно", "Неверно"], correct_answer: "Верно" }, "Неверно", "Верно", "Неверно", "true_false"],
  [{ type: "short_answer", correct_answer: "Абай" }, undefined, " абай ", "Ауэзов", "short_answer"],
  [{ type: "matching", correct_answer: "", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }] }, { "1/2": "0,25" }, matching, { "1/2": "0,25", "1/4": "0,5" }, "matching"],
  [{ type: "multiple_select", correct_answer: "", options: ["2", "3", "4", "5"], correct_answers: ["5", "2", "3"] }, ["4"], ["2", "3", "5"], ["2", "3"], null],
  [{ type: "ordering", correct_answer: "", items: ["a", "b", "c"] }, ["c", "a", "b"], ["a", "b", "c"], ["a", "c", "b"], "ordering"],
  [{ type: "problem", correct_answer: "96.5", unit: "м", answer_kind: "number", tolerance: 2 }, "90", "96,5", "80", "problem"],
  [{ type: "problem", correct_answer: "2*x+3", answer_kind: "expression" }, "x", "3+2x", "2x", null],
].map(([question, ...rest], i) => [{ id: `q${i}`, question: `№${i}`, explanation: "", skill_tag: "", ...question }, ...rest]);

function review(question, answer) {
  const variant = { title: "", instructions: "", questions: [question] };
  const answers = answer === undefined ? {} : { [question.id]: answer };
  // What the student's page holds: the question without its answer, and the revealed review.
  return [answerReview(variant, answers, grade(variant, answers))[0], studentVariant(variant).questions[0]];
}

test("right after submitting, every checkable type is answered as in the test", () => {
  for (const [question, given, right, wrong] of cases) {
    const [item, known] = review(question, given);
    assert.equal(retryQuestion(item, known), known, question.type);
    assert.equal(checkRetry(known, item.correct, right, true), "right", question.type);
    assert.equal(checkRetry(known, item.correct, wrong, true), question.type === "short_answer" ? "differs" : "wrong", question.type);
    // An untouched ordering question already shows an order: the shuffled one.
    assert.equal(checkRetry(known, item.correct, undefined, true), question.type === "ordering" ? "wrong" : "empty", question.type);
  }
});

test("a review opened later reads the type from its texts, or leaves the check to the student", () => {
  for (const [question, given, right, wrong, type] of cases) {
    const [item] = review(question, given);
    const guessed = retryQuestion(item);
    assert.equal(guessed?.type ?? null, type, question.type);
    if (!guessed) continue;
    assert.equal(checkRetry(guessed, item.correct, right, false), "right", question.type);
    // Without the real question a typed answer is never called wrong.
    const typed = type === "short_answer" || type === "problem";
    assert.equal(checkRetry(guessed, item.correct, wrong, false), typed ? "differs" : "wrong", question.type);
  }
});

test("the guessed question never gives the answer away", () => {
  const [item] = review(cases[3][0], cases[3][1]);
  const guessed = retryQuestion(item);
  assert.deepEqual(guessed.pairs, [{ left: "1/2", right: "" }, { left: "1/4", right: "" }]);
  assert.deepEqual(guessed.match_options, ["0,25", "0,5"]);
  assert.deepEqual(retryQuestion(review(cases[5][0], cases[5][1])[0]).items, ["c", "a", "b"]);
  // The unit of a blank answer is part of what is asked for.
  assert.equal(retryQuestion(review(cases[6][0], undefined)[0]).unit, undefined);
});

test("doubtful texts are not turned into a question", () => {
  const item = more => ({ id: "q", question: "?", given: "", correct: "", explanation: "", score: 0, checked: false, ...more });
  for (const more of [
    { correct: "" }, { correct: "a → b → c" }, { correct: "a → b; c → d", given: "x → b; c → d" }, { correct: "$x^2$" },
    { correct: "Очень длинный вариант ответа, который никто не станет печатать" }, { correct: "Верно", dictation: {} },
  ]) assert.equal(retryQuestion(item(more)), null, JSON.stringify(more));
  // The question on the page is not the one that was reviewed, or its options do not hold the answer.
  const known = { id: "q", type: "multiple_choice", question: "?", options: ["1", "2"], skill_tag: "" };
  assert.equal(retryQuestion(item({ correct: "3" }), known), null);
  assert.equal(retryQuestion(item({ correct: "Абай", question: "Другой" }), known).type, "short_answer");
  assert.equal(retryQuestion(item({ correct: "План", given: "x" }), { ...known, type: "essay" }), null);
});

test("a half-filled matching is not checked yet", () => {
  const [item, known] = review(cases[3][0], undefined);
  assert.equal(checkRetry(known, item.correct, { "1/2": "0,5" }, true), "empty");
});

test("only an answer given before opening the solution counts as solved", () => {
  assert.equal(nextMark(undefined, "tried"), "tried");
  assert.equal(nextMark("tried", "solved"), "solved");
  assert.equal(nextMark("shown", "solved"), "shown");
  assert.equal(nextMark("solved", "shown"), "solved");
  assert.equal(nextMark("solved", "tried"), "solved");
});
