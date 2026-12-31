import test from "node:test";
import assert from "node:assert/strict";
import { answerRow, choiceLabel, correctLabel, hasAnswerSheet, matchChoices, scrambledItems, sheetPages } from "../lib/print-sheet.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { writtenVariant } from "../lib/written-work.ts";

const q = (type, extra = {}) => ({ id: `q-${type}`, type, question: "?", correct_answer: "", explanation: "", skill_tag: "", ...extra });
const ru = dictionaries.ru.print.letters;
const kk = dictionaries.kk.print.letters;

test("a choice question has exactly its own letters, in the alphabet of the printed test", () => {
  const question = q("multiple_choice", { options: ["один", "Два ", "три", "четыре"], correct_answer: "два" });
  assert.deepEqual(answerRow(question, ru), { kind: "choice", labels: ["А", "Б", "В", "Г"], marked: [1] });
  assert.deepEqual(answerRow(question, kk).labels, ["A", "B", "C", "D"]);
  assert.equal(correctLabel(question, ru), "Б) Два ");
  assert.deepEqual(answerRow({ ...question, options: ["один", "два"] }, ru).labels, ["А", "Б"]);
  // Past the end of the alphabet both the question and the sheet use numbers.
  assert.deepEqual(answerRow({ ...question, options: Array.from({ length: 10 }, (_, i) => `o${i}`) }, ru).labels.slice(7), ["З", "9", "10"]);
});

test("multi-select marks every right option", () => {
  const question = q("multiple_select", { options: ["2", "3", "4", "5"], correct_answers: ["5", "2", "3"] });
  assert.deepEqual(answerRow(question, ru).marked, [0, 1, 3]);
  assert.equal(correctLabel(question, ru), "А) 2; Б) 3; Г) 5");
});

test("true or false is printed in words, so the sheet repeats them", () => {
  const question = q("true_false", { options: ["Верно", "Неверно"], correct_answer: "Неверно" });
  assert.deepEqual(answerRow(question, ru), { kind: "choice", labels: ["Верно", "Неверно"], marked: [1] });
  assert.equal(correctLabel(question, ru), "Б) Неверно");
});

test("matching has a cell for each number with the letter of its pair", () => {
  const question = q("matching", { pairs: [{ left: "Франция", right: "Париж" }, { left: "Казахстан", right: "Астана" }, { left: "Италия", right: "Рим" }] });
  const row = answerRow(question, ru);
  assert.deepEqual(row, { kind: "cells", labels: ["1", "2", "3"], values: ["Б", "А", "В"] });
  row.values.forEach((letter, i) => assert.equal(matchChoices(question)[ru.indexOf(letter)], question.pairs[i].right));
  assert.equal(correctLabel(question, ru), "1 — Б, 2 — А, 3 — В");
});

test("ordering has a lettered cell for each printed line with its place", () => {
  const question = q("ordering", { items: ["первый", "второй", "третий", "четвёртый"] });
  const row = answerRow(question, ru);
  assert.deepEqual(row.labels, ["А", "Б", "В", "Г"]);
  scrambledItems(question).forEach((item, i) => assert.equal(question.items[Number(row.values[i]) - 1], item));
  assert.equal(correctLabel(question, ru), row.values.join(", "));
});

test("written answers get a line, a long one two lines, a problem its unit", () => {
  assert.deepEqual(answerRow(q("short_answer", { correct_answer: "0,5" }), ru), { kind: "line", lines: 1, answer: "0,5" });
  assert.equal(answerRow(q("short_answer", { correct_answer: "Потому что Земля вращается" }), ru).lines, 2);
  assert.deepEqual(answerRow(q("problem", { correct_answer: "40", unit: "м" }), ru), { kind: "line", lines: 1, answer: "40 м", unit: "м" });
  assert.equal(answerRow(q("problem", { correct_answer: "2*x+3" }), ru).answer, "2*x+3");
});

test("dictations and essays go on another sheet, and alone get no answer sheet", () => {
  for (const type of ["dictation", "essay"]) assert.deepEqual(answerRow(q(type, { correct_answer: "Текст диктанта" }), ru), { kind: "separate" });
  for (const kind of ["dictation", "words", "copy", "essay"]) assert.equal(hasAnswerSheet(writtenVariant(kind, "russian", "Т", "Текст")), false);
  assert.equal(hasAnswerSheet({ title: "", instructions: "", questions: [q("essay"), q("short_answer")] }), true);
  assert.equal(hasAnswerSheet({ title: "", instructions: "", questions: [] }), false);
});

test("the marks on the key name the same options as the list of answers", () => {
  const options = ["a", "b", "c", "d", "e"];
  for (const question of [
    ...options.map(correct_answer => q("multiple_choice", { options, correct_answer })),
    q("multiple_select", { options, correct_answers: ["e", "b"] }),
    q("multiple_choice", { options, correct_answer: "нет такого" }),
  ]) {
    const row = answerRow(question, ru);
    assert.equal(row.marked.map(i => `${choiceLabel(ru, i)}) ${options[i]}`).join("; ") || question.correct_answer, correctLabel(question, ru));
  }
});

test("matching has its own hint for the sheet in every language", () => {
  for (const { print } of Object.values(dictionaries)) {
    assert.notEqual(print.matchSheetHint, print.matchHint);
    assert.ok(print.oneSidedNote);
  }
});

test("up to 50 questions stay on one page; long answers move whole rows to the next", () => {
  const rows = (n, extra) => Array.from({ length: n }, () => answerRow(q("short_answer", extra), ru));
  assert.deepEqual(sheetPages(rows(1)), [[0]]);
  assert.equal(sheetPages(rows(50)).length, 1);
  const pages = sheetPages(rows(50, { correct_answer: "Очень длинный ответ на вопрос" }));
  assert.deepEqual(pages.map(page => page.length), [27, 23]);
  assert.deepEqual(pages.flat(), Array.from({ length: 50 }, (_, i) => i));
});
