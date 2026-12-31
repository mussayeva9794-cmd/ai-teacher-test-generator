import test from "node:test";
import assert from "node:assert/strict";
import { classReport } from "../lib/class-report.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { byAlphabet, firstClass, markCsv, markGroups, markLabel, markList, markScale, markText } from "../lib/mark-list.ts";

const t = dictionaries.ru;
const plain = { "Variant A": { title: "", instructions: "", questions: [] } };
const sor = { "Variant A": { ...plain["Variant A"], assessment: { kind: "sor", rows: [] } } };
const work = (id, name, percentage, more = {}) => ({ id: `a-${id}`, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, submitted_at: "2026-10-24T09:30:00Z", result: { per_question: [] }, ...more });
const link = (id, class_id, more = {}) => ({ id, class_id, is_active: true, variant_name: "Variant A", created_at: "2026-10-20T09:30:00Z", settings: null, ...more });
const member = (id, student_id = null, name = null) => ({ id, email: `${id}@school.kz`, student_id, name });
const group = (id, members, is_active = true) => ({ id, name: id, is_active, web_class_members: members });
const list = (works, { links = [link("l1", null)], classes = [], chosen, variants = plain } = {}) => {
  const groups = markGroups(links, classes, works);
  return markList(works, groups, groups.find((item) => item.id === chosen), variants, "Без имени");
};
const shown = (...args) => list(...args).map((row) => `${row.name}: ${markLabel(row, t)}`);

test("names follow the Kazakh alphabet, also where the browser has no Kazakh collation", () => {
  const letters = [..."аәбвгғдеёжзийкқлмнңоөпрстуұүфхһцчшщъыіьэюя"];
  const original = String.prototype.localeCompare;
  for (const locale of ["kk", "ru", "en"]) {
    String.prototype.localeCompare = function (other) { return original.call(this, other, locale); };
    try {
      assert.equal([...letters].reverse().sort(byAlphabet).join(""), letters.join(""), locale);
      const names = ["Асанов Ян", "Әбенова Іңкәр", "Ғалым Ая", "Ибраев Али", "Ким Виктор", "Қасым Ұлан", "Ұзақ Ая", "Үсен Ая", "Ыбырай Дана", "Ілияс Аян", "Яковлева Анна"];
      assert.deepEqual([...names].reverse().sort(byAlphabet), names, locale);
    } finally { String.prototype.localeCompare = original; }
  }
});

test("marks and percentages are those of the class report", () => {
  const values = [100, 85, 84.99, 65, 64.5, 40, 39.99, 0, null];
  const works = values.map((value, i) => work(`s${i}`, `Ученик ${i}`, value));
  assert.deepEqual(shown(works), ["5 (100%)", "5 (85%)", "4 (84.99%)", "4 (65%)", "3 (64.5%)", "3 (40%)", "2 (39.99%)", "2 (0%)", t.testPage.awaitingReview].map((label, i) => `Ученик ${i}: ${label}`));
  const { bands } = classReport({ variants: plain }, works);
  for (const { grade, count } of bands) assert.equal(list(works).filter((row) => row.grade === grade).length, count);
  assert.equal(markScale, "5 (85–100%), 4 (65–84%), 3 (40–64%), 2 (0–39%)");
});

test("a SOR or SOCH shows the points of its table and never a mark", () => {
  const rows = (...scores) => ({ result: { per_question: scores.map((score, i) => ({ id: `q${i}`, skill_tag: "", score, points: [5, 10, 3][i] })) } });
  const works = [work("a", "А", 72.22, rows(1, 0.8, 0)), work("b", "Б", 72, rows(null, null, null)), work("c", "В", 70, rows(null, null, null)), work("d", "Г", 70), work("e", "Д", null, rows(1, 1, null))];
  assert.deepEqual(shown(works, { variants: sor }), ["А: 13 / 18 (72.22%)", "Б: 72%", "В: 70%", "Г: 70%", `Д: ${t.testPage.awaitingReview}`]);
  assert.equal(markCsv(list(works, { variants: sor }), t), [
    '\ufeff"№";"Ученик";"Балл";"Максимальный балл";"Оценка (%)"', '"1";"А";"13";"18";"72,22"', '"2";"Б";"";"";"72"', '"3";"В";"";"";"70"', '"4";"Г";"";"";"70"', `"5";"Д";"${t.testPage.awaitingReview}";"";""`,
  ].join("\n"));
});

test("a percentage typed by the teacher never becomes points, a mark or an empty column", () => {
  for (const [typed, max] of [[72.5, 18], [72, 18], [39.5, 40], [50, 18]]) {
    const works = [work("a", "А", typed, { result: { per_question: [{ id: "q1", skill_tag: "", score: null, points: max }] } }), work("b", "Б", null)];
    // Also when the table has since been removed from the test: the stored points tell it was a SOR.
    for (const variants of [sor, plain]) {
      assert.deepEqual(shown(works, { variants }), [`А: ${typed}%`, `Б: ${t.testPage.awaitingReview}`]);
      assert.equal(markText(list(works, { variants }), [], t).split("\n")[2], `1. А — ${typed}%`);
      assert.equal(markCsv(list(works, { variants }), t), `\ufeff"№";"Ученик";"Оценка (%)"\n"1";"А";"${String(typed).replace(".", ",")}"\n"2";"Б";"${t.testPage.awaitingReview}"`);
    }
  }
});

test("the list starts with the first class that has a work", () => {
  const classes = [group("7А", [member("a", "a")]), group("7Б", [member("b", "b")]), group("7В", [member("c", "c")])];
  const links = [link("open", null), link("l1", "7А"), link("l2", "7Б"), link("l3", "7В")];
  const first = (works, from = links) => firstClass(markGroups(from, classes, works), works);
  assert.equal(first([work("c", "В", 70, { link_id: "l3" }), work("b", "Б", 70, { link_id: "open" })]), "7Б");
  assert.equal(first([work("z", "Я", 70, { link_id: "open" })]), "7А");
  assert.equal(first([], [links[0], link("open2", null)]), "");
});

test("a class lists all its students once, by any link; those without a work have not submitted", () => {
  const classes = [group("7А", [member("a", "a", "Асель"), member("b", null, "Болат"), member("c", null, "Ғани"), member("x")]), group("7Б", [member("d", "d", "Дана")]), group("old", [member("o")], false)];
  const links = [link("l1", "7А"), link("l2", "7А"), link("l3", "7Б"), link("open", null), link("listed", null, { settings: { allowed_students: ["d@school.kz", "new@school.kz"] } }), link("mistake", "gone", { is_active: false }), link("l4", "old")];
  const works = [work("a", "Асель", 90, { link_id: "l2" }), work("b", "Болат", 50, { link_id: "open", student_email: "B@School.kz" }), work("g", "Гость", 70, { link_id: "l1" }), work("z", "Другой", 70, { link_id: "open" })];
  const data = (chosen) => list(works, { links, classes, chosen }).map((row) => [row.name, row.state]);
  assert.deepEqual(data("7А"), [["Асель", "done"], ["Болат", "done"], ["Гость", "done"], ["Ғани", "missing"], ["x@school.kz", "missing"]]);
  assert.deepEqual(data("7Б"), [["Дана", "missing"]]);
  assert.deepEqual(data("open"), [["Болат", "done"], ["Другой", "done"]]);
  assert.deepEqual(data("listed"), [["Дана", "missing"], ["new@school.kz", "missing"]]);
  assert.deepEqual(data("old"), []);
  // The student of the list and of 7Б is named once.
  assert.deepEqual(data().map(([name]) => name), ["Асель", "Болат", "Гость", "Ғани", "Дана", "Другой", "new@school.kz", "x@school.kz"]);
  assert.deepEqual(markGroups(links, classes, works).map(({ id }) => id), ["7А", "7Б", "old", "open", "listed"]);
});

test("the latest of two works counts, namesakes get their email, a work without a name is kept", () => {
  const works = [work("a", "Али  Омаров", 90, { submitted_at: "2026-10-25T09:30:00Z" }), work("a", "Али Омаров", 20), work("n", " ", 70, { student_email: null })];
  assert.deepEqual(shown(works), ["Али Омаров: 5 (90%)", "Без имени: 4 (70%)"]);
  const classes = [group("7А", [member("a", "a", "Али Омаров"), member("b", null, "Али Омаров")])];
  assert.deepEqual(shown(works.slice(0, 1), { links: [link("l1", "7А")], classes }), ["Али Омаров (a@school.kz): 5 (90%)", "Али Омаров (b@school.kz): Работа не сдана"]);
});

test("the text is numbered and the file is safe for a spreadsheet", () => {
  const rows = list([work("a", '=HYPERLINK("x")', 12.5), work("b", "Ким; Виктор", null)]);
  assert.equal(markText(rows, ["Оценки", "", "7А"], t), `Оценки\n7А\n\n1. =HYPERLINK("x") — 2 (12.5%)\n2. Ким; Виктор — ${t.testPage.awaitingReview}`);
  assert.equal(markCsv(rows, t), `\ufeff"№";"Ученик";"Оценка (2–5)";"Оценка (%)"\n"1";"'=HYPERLINK(""x"")";"2";"12,5"\n"2";"Ким; Виктор";"${t.testPage.awaitingReview}";""`);
});
