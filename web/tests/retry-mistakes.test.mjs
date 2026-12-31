import test from "node:test";
import assert from "node:assert/strict";
import { answerReview, grade, studentVariant } from "../lib/assessment.ts";
import { asksForUnit, checkRetry, nextMark, retryQuestion } from "../lib/retry-mistakes.ts";

const matching = { "1/2": "0,5", "1/4": "0,25" };
// [question, the wrong answer that was submitted, the right one, another wrong one, type read back from the texts alone]
const cases = [
  [{ type: "multiple_choice", options: ["Астана", "Алматы", "Шымкент"], correct_answer: "Астана" }, "Алматы", "Астана", "Шымкент", "short_answer"],
  [{ type: "true_false", options: ["Верно", "Неверно"], correct_answer: "Верно" }, "Неверно", "Верно", "Неверно", "true_false"],
  [{ type: "short_answer", correct_answer: "Абай" }, undefined, " абай ", "Ауэзов", "short_answer"],
  [{ type: "matching", correct_answer: "", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }] }, { "1/2": "0,25" }, matching, { "1/2": "0,25", "1/4": "0,5" }, "matching"],
  [{ type: "multiple_select", correct_answer: "", options: ["2", "3", "4", "5"], correct_answers: ["5", "2", "3"] }, ["4"], ["2", "3", "5"], ["2", "3"], null],
  [{ type: "ordering", correct_answer: "", items: ["a", "b", "c"] }, ["c", "a", "b"], ["a", "b", "c"], ["a", "c", "b"], "ordering"],
  [{ type: "problem", correct_answer: "96.5", unit: "м", answer_kind: "number", tolerance: 2 }, "90", "96,5", "80", "short_answer"],
  [{ type: "problem", correct_answer: "2*x+3", answer_kind: "expression" }, "x", "3+2x", "2x", null],
].map(([question, ...rest], i) => [{ id: `q${i}`, question: `№${i}`, explanation: "", skill_tag: "", ...question }, ...rest]);

function review(question, answer) {
  const variant = { title: "", instructions: "", questions: [question] };
  const answers = answer === undefined ? {} : { [question.id]: answer };
  // What the student's page holds: the question without its answer, and the revealed review.
  return [answerReview(variant, answers, grade(variant, answers))[0], studentVariant(variant).questions[0]];
}

const reviewed = more => ({ id: "q", question: "?", given: "", correct: "", explanation: "", score: 0, checked: false, ...more });

test("right after submitting, every checkable type is answered as in the test", () => {
  for (const [question, given, right, wrong] of cases) {
    const [item, known] = review(question, given);
    assert.equal(retryQuestion(item, known), known, question.type);
    assert.equal(checkRetry(known, item.correct, right), "right", question.type);
    assert.equal(checkRetry(known, item.correct, wrong), question.type === "short_answer" ? "differs" : "wrong", question.type);
    // An untouched ordering question already shows an order: the shuffled one.
    assert.equal(checkRetry(known, item.correct, undefined), question.type === "ordering" ? "wrong" : "empty", question.type);
  }
});

test("a review opened later reads the type from its texts, or leaves the check to the student", () => {
  for (const [question, given, right, wrong, type] of cases) {
    const [item] = review(question, given);
    const guessed = retryQuestion(item);
    assert.equal(guessed?.type ?? null, type, question.type);
    if (!guessed) continue;
    // Without the real question a number is plain text, so its unit is part of the answer.
    assert.equal(checkRetry(guessed, item.correct, question.unit ? `${right}${question.unit}` : right), "right", question.type);
    // Without the real question a typed answer is never called wrong.
    assert.equal(checkRetry(guessed, item.correct, wrong), type === "short_answer" ? "differs" : "wrong", question.type);
  }
});

test("the guessed question never gives the answer away", () => {
  const [item] = review(cases[3][0], cases[3][1]);
  const guessed = retryQuestion(item);
  assert.deepEqual(guessed.pairs, [{ left: "1/2", right: "" }, { left: "1/4", right: "" }]);
  assert.deepEqual(guessed.match_options, ["0,25", "0,5"]);
  assert.deepEqual(retryQuestion(review(cases[5][0], cases[5][1])[0]).items, ["c", "a", "b"]);
  // Nor does it name the unit.
  assert.deepEqual(retryQuestion(review(cases[6][0], "90")[0]), { id: "q6", question: "№6", skill_tag: "", type: "short_answer" });
});

const typed = { id: "q", type: "short_answer", question: "?", skill_tag: "" };

test("a part of the key is never accepted, the whole key always is", () => {
  for (const [key, part] of [["10 000", "10"], ["5 000 тенге", "5"], ["2 1/3", "2"], ["2 и 3", "2"], ["1 : 100", "1"], ["3 · 10^8 м/с", "3"], ["2 часа 30 минут", "2"], ["96 м", "96"]]) {
    for (const given of ["", "7"]) {
      const guessed = retryQuestion(reviewed({ correct: key, given }));
      assert.equal(guessed?.type ?? null, /\^|часа/.test(key) ? null : "short_answer", key);
    }
    assert.equal(checkRetry(typed, key, part), "differs", key);
    assert.equal(checkRetry(typed, key, key), "right", key);
  }
});

test("a typed answer may be formatted differently", () => {
  for (const [a, b] of [["25%", "25 %"], ["5кг", "5 кг"], ["1941-1945", "1941–1945"], ["1941 — 1945", "1941-1945"], ["−5", "-5"], ["10000", "10 000"], ["1234567,5 тг", "1 234 567.5 тг"],
    ["10000", "10\u00a0000"], ["Да.", "Да"], ["x + 1", "x+1"], ["0,5", "0.5"], ["2 1 / 3", "2 1/3"], ["Абай  Құнанбайұлы", "абай құнанбайұлы"]]) {
    assert.equal(checkRetry(typed, a, b), "right", `${a} = ${b}`);
    assert.equal(checkRetry(typed, b, a), "right", `${b} = ${a}`);
  }
});

test("really different typed answers stay different", () => {
  for (const [a, b] of [["2 1/3", "21/3"], ["1 2", "12"], ["10 00", "1000"], ["1000 000", "1000000"], ["2 100/3", "2100/3"], ["1,5 100", "1,5100"], ["1, 2", "1,2"], ["не верно", "неверно"], ["-5", "5"], ["Да", "."]]) {
    assert.equal(checkRetry(typed, a, b), "differs", `${a} / ${b}`);
    assert.equal(checkRetry(typed, b, a), "differs", `${b} / ${a}`);
  }
});

test("the unit is asked for only when a reopened key is a number with something after it", () => {
  const hint = (correct, given = "7") => asksForUnit(retryQuestion(reviewed({ correct, given })), undefined, correct);
  for (const key of ["96.5 м", "5 кг", "5кг", "25%", "25 %", "-3,5 °C", "5 000 тенге", "20 м/с"]) assert.equal(hint(key), true, key);
  for (const key of ["96", "10 000", "0,5", "2 1/3", "2 и 3", "1 : 100", "1941–1945", "Астана", "класс 5", "25.", "2 часа 30 минут"]) assert.equal(hint(key), false, key);
  // The question itself is on the page, or it is not typed as text.
  assert.equal(asksForUnit(typed, typed, "5 кг"), false);
  assert.equal(asksForUnit({ ...typed, type: "matching" }, undefined, "5 кг"), false);
  assert.equal(asksForUnit(null, undefined, "5 кг"), false);
});

test("only a short key is typed in", () => {
  for (const [correct, type] of [["Вода переходит в пар", null], ["Электромагнитная индукция Фарадея", null], ["Великая Отечественная война", "short_answer"], ["Астана", "short_answer"]]) {
    assert.equal(retryQuestion(reviewed({ correct, given: "x" }))?.type ?? null, type, correct);
  }
});

test("matching is read from the texts only when the student's answer has the same form", () => {
  const correct = "вода → пар; лед → вода";
  for (const given of ["", "вода", "вода → пар", "лед → пар; вода → вода", "вода → камень; лед → вода"]) assert.equal(retryQuestion(reviewed({ correct, given })), null, given);
  for (const given of ["вода → вода; лед → пар", "вода → пар; лед → —"]) assert.equal(retryQuestion(reviewed({ correct, given })).type, "matching", given);
});

test("options that hold the list separator are left to the student", () => {
  const known = { ...typed, type: "multiple_select", options: ["a; b", "a", "b"] };
  assert.equal(retryQuestion(reviewed({ correct: "a; b", given: "a" }), known), null);
});

test("doubtful texts are not turned into a question", () => {
  const item = reviewed;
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
  assert.equal(checkRetry(known, item.correct, { "1/2": "0,5" }), "empty");
});

test("only an answer given before opening the solution counts as solved", () => {
  assert.equal(nextMark(undefined, "tried"), "tried");
  assert.equal(nextMark("tried", "solved"), "solved");
  assert.equal(nextMark("shown", "solved"), "shown");
  assert.equal(nextMark("solved", "shown"), "solved");
  assert.equal(nextMark("solved", "tried"), "solved");
});
