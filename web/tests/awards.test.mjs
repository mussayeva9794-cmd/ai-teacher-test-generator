import test from "node:test";
import assert from "node:assert/strict";
import { deserves, fitted, ranking } from "../lib/awards.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { markGroups } from "../lib/mark-list.ts";

const work = (id, name, percentage, more = {}) => ({ id: `a-${id}`, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, submitted_at: "2026-10-24T09:30:00Z", result: null, ...more });
const rank = (works, groups = [], chosen) => ranking(works, groups, chosen, "Без имени");
const places = (works) => rank(works).ranked.map((row) => `${row.place} ${row.label} ${row.percentage}`);
const top = (works, least = null) => rank(works).ranked.filter((row) => deserves(row, least)).map((row) => row.label);

test("equal results share a place, so the first three places may be more than three students", () => {
  const works = [work("s1", "Болат", 70), work("s2", "Әсел", 90), work("s3", "Дана", 90), work("s4", "Ким", 80.5), work("s5", "Самал", 70), work("s6", "Тимур", 69.99)];
  assert.deepEqual(places(works), ["1 Әсел 90", "1 Дана 90", "2 Ким 80.5", "3 Болат 70", "3 Самал 70", "4 Тимур 69.99"]);
  assert.deepEqual(top(works), ["Әсел", "Дана", "Ким", "Болат", "Самал"]);
  // The same result calculated in another order of questions.
  assert.deepEqual(places([work("s1", "А", 66.67), work("s2", "Б", 66.67000000000002)]), ["1 А 66.67", "1 Б 66.67"]);
});

test("the chosen percentage counts itself, and an impossible one selects nobody", () => {
  const works = [work("s1", "А", 85), work("s2", "Б", 84.99), work("s3", "В", 100), work("s4", "Г", 0)];
  assert.deepEqual(top(works, 85), ["В", "А"]);
  assert.deepEqual(top(works, 1), ["В", "А", "Б"]);
  for (const least of [0, -5, 101, NaN]) assert.deepEqual(top(works, least), [], String(least));
});

test("a zero never wins, even where nobody has more", () => {
  assert.deepEqual(top([work("s1", "А", 0), work("s2", "Б", 0)]), []);
  assert.deepEqual(top([work("s1", "А", 0), work("s2", "Б", 10)]), ["Б"]);
  assert.deepEqual(rank([]), { ranked: [], waiting: 0 });
});

test("a work waiting for the teacher has no place and is counted apart", () => {
  const { ranked, waiting } = rank([work("s1", "А", null), work("s2", "Б", 40), work("s3", "В", null)]);
  assert.deepEqual(ranked.map((row) => [row.label, row.place]), [["Б", 1]]);
  assert.equal(waiting, 2);
});

test("a student with several works is there once, with the best one", () => {
  const works = [work("s1", "А", 60, { id: "1" }), work("s1", "А", 95, { id: "2" }), work("s1", "А", null, { id: "3", submitted_at: "2026-10-25T09:30:00Z" }), work("s2", "Б", 90)];
  for (const order of [works, [...works].reverse()]) {
    assert.deepEqual(places(order), ["1 А 95", "2 Б 90"]);
    assert.equal(rank(order).waiting, 0);
  }
});

test("emails tell namesakes apart for the teacher, but never get on a certificate", () => {
  const { ranked } = rank([work("s1", "Дана  Ким ", 90), work("s2", "дана ким", 80), work("s3", "s3@school.kz", 70, { student_email: null }), work("s4", "Student", 60, { student_email: null })]);
  assert.deepEqual(ranked.map((row) => [row.label, row.name]), [["Дана Ким (s1@school.kz)", "Дана Ким"], ["дана ким (s2@school.kz)", "дана ким"], ["s3@school.kz", ""], ["Student", ""]]);
});

test("the places are those within the chosen class", () => {
  const works = [work("s1", "А", 90), work("s2", "Б", 80, { link_id: "l2" }), work("s3", "В", 70, { link_id: "l2" })];
  const link = (id, class_id) => ({ id, class_id, is_active: true, variant_name: "Variant A", created_at: "2026-10-20T09:30:00Z", settings: null });
  const groups = markGroups([link("l1", "7А"), link("l2", "7Б")], ["7А", "7Б"].map((id) => ({ id, name: id, is_active: true, web_class_members: [] })), works);
  const inside = (id) => rank(works, groups, groups.find((group) => group.id === id)).ranked.map((row) => `${row.place} ${row.label}`);
  assert.deepEqual(inside("7Б"), ["1 Б", "2 В"]);
  assert.deepEqual(inside(""), ["1 А", "2 Б", "3 В"]);
});

test("long texts and long words get smaller letters, short ones stay", () => {
  assert.equal(fitted("Ким Дана", 13, 40, 18), 13);
  assert.equal(fitted("", 13, 40, 18), 13);
  assert.ok(fitted("а ".repeat(60), 13, 40, 18) < 8);
  assert.ok(fitted("а".repeat(30), 13, 40, 18) <= 8);
});

test("the words on the certificate name the test, or do without a title", () => {
  assert.deepEqual(["ru", "kk", "en"].map((locale) => dictionaries[locale].awards.text("Дроби")), [
    "награждается за высокий результат в тесте «Дроби»", "«Дроби» тестінде жоғары нәтиже көрсеткені үшін марапатталады", "is awarded this certificate for an excellent result in the test “Дроби”",
  ]);
  for (const t of Object.values(dictionaries)) assert.doesNotMatch(t.awards.text(""), /[«»“”]|\s$|^\s/);
  assert.deepEqual([1, 2, 3].map(dictionaries.ru.awards.place), ["I место", "II место", "III место"]);
  assert.deepEqual([1, 2, 3].map(dictionaries.en.awards.place), ["1st place", "2nd place", "3rd place"]);
});
