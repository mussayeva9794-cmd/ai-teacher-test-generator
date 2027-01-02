import test from "node:test";
import assert from "node:assert/strict";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { LOCALES, testLanguage } from "../lib/i18n/config.ts";
import { boardQuestions } from "../lib/board-review.ts";
import { questionProblem } from "../lib/question-validation.ts";
import { sampleFile, sampleTest } from "../lib/sample-test.ts";
import { questionScore } from "../lib/scoring.ts";
import { readTestFile } from "../lib/test-file.ts";

const questionsOf = locale => sampleTest(locale).variants["Variant A"].questions;

test("the import takes the sample in every language and keeps all of it", () => {
  for (const locale of LOCALES) {
    assert.deepEqual(readTestFile(sampleFile(locale)), { test: sampleTest(locale) }, locale);
    assert.equal(sampleTest(locale).language, testLanguage(locale));
  }
});

test("the title says that it is an example", () => {
  assert.match(sampleTest("ru").title, /^Пример теста/);
  assert.match(sampleTest("kk").title, /^Тест үлгісі/);
  assert.match(sampleTest("en").title, /^Sample test/);
});

test("every language has the same questions with the same right answers", () => {
  const shape = locale => questionsOf(locale).map(q => ({
    id: q.id, type: q.type, options: q.options?.length, pairs: q.pairs?.length, formula: q.formula, tolerance: q.tolerance,
    right: q.options?.indexOf(q.correct_answer), rights: q.correct_answers?.map(answer => q.options.indexOf(answer)),
    formulas: q.question.match(/\$[^$]+\$/g)?.sort(),
  }));
  for (const locale of LOCALES) assert.deepEqual(shape(locale), shape("ru"), locale);
  assert.deepEqual(questionsOf("ru").map(q => q.type), ["multiple_choice", "multiple_select", "true_false", "short_answer", "matching", "problem"]);
});

test("every question is complete: a valid answer, an explanation and its own topic", () => {
  for (const locale of LOCALES) {
    const questions = questionsOf(locale);
    for (const q of questions) {
      assert.equal(questionProblem(q), null, `${locale} ${q.id}`);
      assert.ok(q.explanation.trim() && q.skill_tag.trim(), `${locale} ${q.id}`);
      if (q.type === "multiple_choice" || q.type === "true_false") assert.ok(q.options.includes(q.correct_answer), `${locale} ${q.id}`);
      if (q.type === "multiple_select") assert.ok(q.correct_answers.length > 1 && q.correct_answers.every(answer => q.options.includes(answer)), `${locale} ${q.id}`);
      // A topic is shown above the question on the board: it must not give the answer away.
      if (q.correct_answer) assert.ok(!q.skill_tag.toLowerCase().includes(q.correct_answer.toLowerCase()), `${locale} ${q.id}`);
    }
    assert.equal(new Set(questions.map(q => q.skill_tag)).size, questions.length, locale);
    assert.deepEqual(boardQuestions(questions).skipped, [], locale);
  }
});

test("the right answers score full marks and the wrong ones nothing", () => {
  const right = {
    ru: { peak: "Хан-Тенгри", mammals: ["Каспийский тюлень", "Летучая мышь"], sun: "Неверно", biology: " биология ", units: { "Сила": "ньютон", "Давление": "паскаль", "Энергия": "джоуль" }, equation: "7" },
    kk: { peak: "Хан Тәңірі", mammals: ["Каспий итбалығы", "Жарқанат"], sun: "Бұрыс", biology: "биология", units: { "Күш": "ньютон", "Қысым": "паскаль", "Энергия": "джоуль" }, equation: "7" },
    en: { peak: "Khan Tengri", mammals: ["Caspian seal", "Bat"], sun: "False", biology: "biology", units: { Force: "newton", Pressure: "pascal", Energy: "joule" }, equation: "7" },
  };
  for (const locale of LOCALES) for (const q of questionsOf(locale)) assert.equal(questionScore(q, right[locale][q.id]), 1, `${locale} ${q.id}`);
  for (const locale of LOCALES) {
    const sun = questionsOf(locale).find(q => q.id === "sun");
    assert.equal(questionScore(sun, sun.options[0]), 0);
  }
});

test("each language is its own, with Kazakh letters in Kazakh", () => {
  assert.doesNotMatch(sampleFile("en"), /[А-Яа-яЁё]/);
  assert.doesNotMatch(sampleFile("ru"), /[әғқңөұүһі]/i);
  for (const text of [sampleTest("kk").title, ...questionsOf("kk").flatMap(q => [q.question, q.explanation])]) assert.match(text, /[әғқңөұүһі]/i);
});

test("the hint names the buttons and the tab as they are called on the page", () => {
  for (const [locale, { testPage: p }] of Object.entries(dictionaries)) {
    for (const label of [p.boardRun, p.printTest, p.publish, p.tabShare]) assert.match(p.sampleHint, new RegExp(`[«“]${label}[»”]`), `${locale} ${label}`);
  }
});
