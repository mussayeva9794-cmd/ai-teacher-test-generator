import test from "node:test";
import assert from "node:assert/strict";
import { searchTests, searchWords, sortTests } from "../lib/test-filter.ts";

const row = (title, topic = "", grade_level = "", language = "russian") => ({ title, topic, grade_level, language });
const tests = [
  row("Тест 10", "Зелёные растения", "7"),
  row("Тест 2", "Дроби", "17 класс"),
  row("Қазақ хандығы", "Тарих", "7-сынып", "kazakh"),
  row("Algebra", "Fractions", "Grade 7", "english"),
  row("Тест 7", "Проценты", "8 «А» класс"),
];
const found = (query) => searchTests(tests, query).map((item) => item.title);

test("every word has to match, in any order and any field", () => {
  assert.deepEqual(found("  ДРОБИ   тест "), ["Тест 2"]);
  assert.deepEqual(found("дроби проценты"), []);
  assert.deepEqual(found("зеленые"), ["Тест 10"]);
  assert.deepEqual(found("ЗЕЛЁНЫЕ"), ["Тест 10"]);
  assert.deepEqual(found("ҚАЗАҚ ханд"), ["Қазақ хандығы"]);
  assert.deepEqual(found("english"), ["Algebra"]);
});

test("a grade is found however it was written, and is not mixed up with other numbers", () => {
  for (const query of ["7 класс", "7-й класс", "7класс", "класс 7", "7 сынып", "7-сынып", "grade 7", "Grade 7,"]) {
    assert.deepEqual(found(query), ["Тест 10", "Қазақ хандығы", "Algebra"], query);
  }
  assert.deepEqual(found("7"), ["Тест 10", "Қазақ хандығы", "Algebra", "Тест 7"]);
  for (const query of ["8 класс", "8А", "8а класс", "8 «а» класс"]) assert.deepEqual(found(query), ["Тест 7"], query);
  assert.deepEqual(found("8б класс"), []);
  assert.deepEqual(found("1"), []);
  assert.deepEqual(searchTests([row("Без класса"), row("Без уровня")], "класс").length, 1);
});

test("a query without words is no search at all", () => {
  for (const query of ["", "   ", " - ?"]) {
    assert.deepEqual(searchWords(query), []);
    assert.equal(searchTests(tests, query).length, tests.length);
  }
});

test("missing fields do not break the search", () => {
  assert.equal(searchTests([{ title: "Дроби", topic: null, grade_level: null, language: null }], "дроби").length, 1);
});

test("sorting keeps the loaded list intact and understands numbers and Kazakh letters", () => {
  const before = [...tests];
  assert.deepEqual(sortTests(tests, "newest", "ru-RU"), before);
  assert.deepEqual(sortTests(tests, "oldest", "ru-RU"), [...before].reverse());
  assert.deepEqual(sortTests(tests, "title", "ru-RU").map((item) => item.title).filter((title) => title.startsWith("Тест")), ["Тест 2", "Тест 7", "Тест 10"]);
  assert.deepEqual(sortTests(["Лас", "Қала", "Кітап", "Ән", "Ана"].map((title) => row(title)), "title", "kk-KZ").map((item) => item.title), ["Ана", "Ән", "Кітап", "Қала", "Лас"]);
  assert.deepEqual(tests, before);
});
