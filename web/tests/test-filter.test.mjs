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

test("a grade is found however it was written", () => {
  for (const query of ["7 класс", "7-й класс", "7класс", "класс 7", "7 сынып", "7-ші сынып", "grade 7", "7-го класса", "7"]) {
    assert.deepEqual(found(query), ["Тест 10", "Қазақ хандығы", "Algebra", "Тест 7"], query);
  }
  for (const query of ["8 класс", "8А", "8а класс", "8 «а» класс"]) assert.deepEqual(found(query), ["Тест 7"], query);
});

test("a test never disappears while the query that finds it is being typed", () => {
  for (const [title, grade, ...queries] of [
    ["Алгебра", "7-сынып", "сынып", "7 сынып", "7-сынып", "7сынып", "7-класс", "7 класс", "7-ші сынып", "7-шы сынып", "алгебра 7 сыныбы"],
    ["7-сынып алгебрасы", "", "сынып алгебрасы", "7 класс", "7-сынып алгебрасы"],
    ["Grade 7 review", "", "grade 7 review", "7th grade", "7 класс"],
    ["Задания для 5 класса", "", "для класса", "5 классов", "5-х классов"], ["Работа 5 в классе", "", "в классе", "5 в классе"],
    ["Тест 7 Классическая механика", "", "Тест 7 Классическая механика"], ["Дружба", "7", "класс 7 дружба", "7-го класса", "7-м классе"],
    ["Опрос", "5 кл.", "5 класс", "5 кл. опрос"], ["Опрос", "7-8 класс", "7 класс", "8 класс"], ["Опрос", "7, 8 классы", "7 класс"],
    ["План 2024-2025", "", "2024-2025"], ["Тест 2024 год", "", "тест 2024 год", "2024год"], ["СОР №2 за 2 четверть", "", "2-я четверть", "за 2-ю четверть"], ["Масса 5 кг", "", "5кг", "масса 5 кг"], ["Радиоактивный распад", "9", "активный 9"],
    ["Ән мен күй", "8 Ә сынып", "8 Ә сынып", "8ә", "8ә сынып күй", "ҮЙ"], ["Тест", "7 «Б»", "7б", "7-б класс", "7Б класс", "7 «Б» класс"],
  ]) for (const query of queries) for (let end = 1; end <= query.length; end += 1) {
    assert.equal(searchTests([row(title, "", grade)], query.slice(0, end)).length, 1, `${title} / ${grade}: ${query.slice(0, end)}`);
  }
});

test("numbers and class letters are not mixed up", () => {
  for (const [title, grade, query] of [
    ["Алгебра", "17 класс", "7"], ["Алгебра", "17 класс", "7 класс"], ["Опрос", "10 класс", "1 класс"], ["Опрос", "11", "1 класс"],
    ["Алгебра", "7Б", "7а"], ["Алгебра", "7Б", "7-а"], ["Работа: алгебра", "8 «А»", "8 «Б»"], ["Алгебра", "7 «Б»", "7а класс"], ["Опрос", "8 «Б»", "8а"], ["Тест 2024", "", "тест 20 год"], ["Опрос", "", "класс"],
  ]) assert.equal(searchTests([row(title, "", grade)], query).length, 0, `${title} / ${grade}: ${query}`);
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
