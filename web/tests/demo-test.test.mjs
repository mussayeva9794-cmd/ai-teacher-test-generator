import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { correctText } from "../lib/answer-format.ts";
import { demoVariant, isAnswered, translateAnswers } from "../lib/demo-test.ts";
import { LOCALES } from "../lib/i18n/config.ts";
import { isValidVariant, questionProblem } from "../lib/question-validation.ts";
import { questionScore } from "../lib/scoring.ts";
import { previewVariant } from "../lib/student-preview.ts";

const rightAnswers = {
  ru: { peak: "Хан-Тенгри", units: { "Сила": "ньютон", "Давление": "паскаль", "Энергия": "джоуль" }, equation: "7", mammals: ["Каспийский тюлень", "Летучая мышь"] },
  kk: { peak: "Хан Тәңірі", units: { "Күш": "ньютон", "Қысым": "паскаль", "Энергия": "джоуль" }, equation: "7", mammals: ["Каспий итбалығы", "Жарқанат"] },
  en: { peak: "Khan Tengri", units: { Force: "newton", Pressure: "pascal", Energy: "joule" }, equation: "7", mammals: ["Caspian seal", "Bat"] },
};
const scores = (locale, answers) => Object.fromEntries(demoVariant(locale).questions.map(q => [q.id, questionScore(q, answers[q.id])]));
const all = score => ({ peak: score, units: score, equation: score, mammals: score });

test("every language has the same valid questions", () => {
  const shape = locale => demoVariant(locale).questions.map(q => ({
    id: q.id, type: q.type, options: q.options?.length, pairs: q.pairs?.length, formula: q.formula,
    right: q.options?.indexOf(q.correct_answer), rights: q.correct_answers?.map(answer => q.options.indexOf(answer)),
    formulas: q.question.match(/\$[^$]+\$/g)?.sort(), solution: q.explanation.match(/\$[^$]+\$/g),
  }));
  for (const locale of LOCALES) {
    const { questions } = demoVariant(locale);
    assert.deepEqual(questions.map(questionProblem), [null, null, null, null], locale);
    assert.ok(isValidVariant({ ...demoVariant(locale), title: "T" }), locale);
    assert.deepEqual(shape(locale), shape("ru"), locale);
    for (const q of questions) {
      assert.ok(q.explanation.trim(), `${locale} ${q.id}`);
      for (const answer of [q.correct_answer, ...(q.correct_answers ?? [])].filter(Boolean)) if (q.options) assert.ok(q.options.includes(answer), `${locale} ${q.id}`);
    }
  }
  assert.equal(new Set(demoVariant("ru").questions.map(q => q.type)).size, 4);
});

test("the equation really has the answer the check expects", () => {
  const equation = demoVariant("ru").questions.find(q => q.id === "equation");
  assert.equal((2 * Number(equation.correct_answer) + 1) / 3, 5);
});

test("texts are in their own language", () => {
  assert.doesNotMatch(JSON.stringify(demoVariant("en")), /[А-Яа-яЁё]/);
  const [ru, kk] = ["ru", "kk"].map(locale => demoVariant(locale).questions);
  ru.forEach((q, i) => { assert.notEqual(q.question, kk[i].question); assert.notEqual(q.explanation, kk[i].explanation); assert.match(kk[i].question, /[әғқңөұүһі]/i); });
});

test("the right answers are accepted in every language", () => {
  for (const locale of LOCALES) assert.deepEqual(scores(locale, rightAnswers[locale]), all(1), locale);
  for (const typed of [" 7 ", "7,0", "7.0"]) assert.equal(scores("ru", { equation: typed }).equation, 1, typed);
});

test("wrong, partial and empty answers are not full marks", () => {
  for (const locale of LOCALES) {
    const [peak, units, , mammals] = demoVariant(locale).questions;
    for (const option of peak.options.filter(option => option !== rightAnswers[locale].peak)) assert.equal(questionScore(peak, option), 0);
    const [a, b, c] = units.pairs;
    assert.equal(questionScore(units, { [a.left]: b.right, [b.left]: c.right, [c.left]: a.right }), 0);
    assert.ok(questionScore(units, { [a.left]: a.right }) < 1);
    assert.equal(questionScore(mammals, mammals.options), 0);
    assert.equal(questionScore(mammals, [mammals.options[1]]), 0.5);
    assert.deepEqual(scores(locale, {}), all(0));
    assert.deepEqual(scores(locale, { peak: "", units: {}, equation: " ", mammals: [] }), all(0));
  }
  for (const typed of ["7.05", "15", "x", "-7"]) assert.equal(scores("ru", { equation: typed }).equation, 0, typed);
});

test("an empty answer is told apart from a wrong one", () => {
  for (const empty of [undefined, null, "", "  ", [], {}, { "Сила": "" }]) assert.equal(isAnswered(empty), false, JSON.stringify(empty));
  for (const given of ["0", "Белуха", ["Беркут"], { "Сила": "", "Давление": "джоуль" }]) assert.equal(isAnswered(given), true, JSON.stringify(given));
});

test("answers follow the interface language", () => {
  for (const from of LOCALES) for (const to of LOCALES) assert.deepEqual(translateAnswers(rightAnswers[from], from, to), rightAnswers[to], `${from} to ${to}`);
  assert.deepEqual(translateAnswers({}, "ru", "kk"), {});
  assert.deepEqual(translateAnswers({ peak: "Белуха", units: { "Сила": "джоуль", "Энергия": "" }, equation: "12", mammals: [] }, "ru", "en"),
    { peak: "Belukha", units: { Force: "joule", Energy: "" }, equation: "12", mammals: [] });
});

test("the questions are shown without their answers, and the choices do not give the pairs away", () => {
  for (const locale of LOCALES) {
    const shown = previewVariant(demoVariant(locale), "demo").questions;
    assert.doesNotMatch(JSON.stringify(shown), /correct_answer|explanation|formula/);
    const units = demoVariant(locale).questions[1];
    assert.notDeepEqual(shown[1].match_options, units.pairs.map(pair => pair.right));
    assert.ok(correctText(units).includes(units.pairs[0].right));
  }
});

test("the landing page does not load the sample or its formula code", () => {
  const landing = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(landing, /math-text|math-field|demo-test/);
  assert.match(landing, /href="\/demo" prefetch=\{false\}/);
});
