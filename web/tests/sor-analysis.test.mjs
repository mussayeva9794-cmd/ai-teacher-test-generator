import test from "node:test";
import assert from "node:assert/strict";
import { classReport } from "../lib/class-report.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { markGroups } from "../lib/mark-list.ts";
import { LEVELS, sorFacts, sorLists, sorReport, sorText } from "../lib/sor-analysis.ts";

const { ru, kk } = dictionaries;
const day = (value) => value.slice(0, 10).split("-").reverse().join(".");
const question = (id, skill_tag = "", extra = {}) => ({ id, type: "short_answer", question: `Текст ${id}`, correct_answer: "да", explanation: "", skill_tag, ...extra });
const variant = (questions, rows, kind = "sor") => ({ title: "", instructions: "", questions, ...(rows ? { assessment: { kind, rows } } : {}) });
const row = (task, criterion, points, descriptor = "") => ({ task, criterion, descriptor, points });
const makeTest = (variants, extra = {}) => ({ id: "t", owner_id: "o", title: "СОР 1", topic: "", language: "russian", grade_level: "7", status: "published", created_at: "2026-10-20T09:00:00Z", variants, ...extra });
const plainTest = makeTest({ "Variant A": variant([question("q1"), question("q2")]) });
/** scores by question id; null for an answer the teacher still has to score. */
const work = (id, percentage, scores = {}, extra = {}) => ({
  id, link_id: "l1", student_id: id, student_name: id, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, answers: {}, submitted_at: "2026-10-26T09:00:00Z",
  result: { per_question: Object.entries(scores).map(([key, score]) => ({ id: key, skill_tag: "", score: score ?? 0, requires_manual_review: score === null })) }, ...extra,
});
const link = (id, class_id = null) => ({ id, class_id, is_active: true, variant_name: "Variant A", created_at: "2026-10-20T09:00:00Z", settings: null });
const group = (id, name, ...members) => ({ id, name, is_active: true, created_at: "", web_class_members: members.map((member) => ({ id: member, student_id: member, email: `${member}@school.kz`, created_at: "" })) });
function report(test, works, { links = [link("l1")], classes = [], pick, t = ru } = {}) {
  const groups = markGroups(links, classes, works);
  return sorReport(test, works, groups, groups.find(({ id }) => id === pick), t);
}
const levels = (result) => result.levels.map(({ students }) => students);
const facts = (result, test = plainTest, subject = "") => Object.fromEntries(sorFacts(result, test, subject, ru, day));

test("every percentage falls into exactly one level, also between the whole ones", () => {
  const marks = [0, 39, 39.5, 39.99, 40, 84, 84.5, 84.99, 85, 100];
  const result = report(plainTest, marks.map((mark) => work(`s${mark}`, mark)));
  assert.deepEqual(levels(result), [["s100", "s85"], ["s40", "s84", "s84.5", "s84.99"], ["s0", "s39", "s39.5", "s39.99"]]);
  assert.deepEqual(result.levels.map(({ name, range }) => `${name} ${range}`), ["Высокий (85–100%)", "Средний (40–84%)", "Низкий (0–39%)"]);
  for (let mark = 0; mark <= 10000; mark += 1) assert.equal(LEVELS.filter(({ from, to }) => mark / 100 >= from && mark / 100 < to + 1).length, 1, String(mark / 100));
});

test("quality and pass rate are those of the class report", () => {
  const works = [90, 70, 50, 20].map((mark) => work(`s${mark}`, mark));
  const result = report(plainTest, works);
  assert.deepEqual(result.summary, classReport(plainTest, works));
  const top = facts(result);
  assert.equal(top["Качество знаний"], "50% (доля оценок 4–5: 2 из 4)");
  assert.equal(top["Успеваемость"], "75% (доля оценок 3–5: 3 из 4)");
});

test("nobody has submitted: no summary, no levels, no lists", () => {
  const result = report(plainTest, []);
  assert.deepEqual([result.wrote, result.summary, result.pending, result.max], [0, null, "", ""]);
  assert.deepEqual(levels(result), [[], [], []]);
  assert.deepEqual(sorLists(result, ru), []);
});

test("works still to be checked make the figures preliminary and stay out of the levels and the lists", () => {
  const works = [work("a", 100, { q1: 1, q2: 1 }), work("b", null, { q1: 0, q2: null })];
  const result = report(plainTest, works);
  assert.equal(result.pending, "Результаты предварительные. Ещё 1 работа ждёт проверки учителя и не учтена в оценках.");
  assert.deepEqual([result.wrote, levels(result).flat()], [2, ["a"]]);
  assert.deepEqual(result.hard, []);
  assert.match(sorText(result, plainTest, { subject: "", difficulties: "", reasons: "", plan: "" }, ru, day), /предварительные/);
  const none = report(plainTest, [works[1]]);
  assert.equal(none.summary, null);
  assert.match(none.pending, /1 работа ждёт/);
});

const rubric = [row(1, "Складывает дроби", 1), row(2, "Сравнивает дроби", 3), row(3, "складывает  дроби ", 3)];
const three = [question("q1", "Т1"), question("q2", "Т2"), question("q3", "Т1")];

test("with a table the class is judged by criterion, by the points of its tasks", () => {
  const sor = makeTest({ "Variant A": variant(three, rubric) });
  const result = report(sor, [work("a", 57.14, { q1: 1, q2: 0, q3: 1 }), work("b", 50, { q1: 0, q2: 0.5, q3: 1 })]);
  // Дроби: (1 + 3 + 0 + 3) of 8; сравнение: 1.5 of 6.
  assert.deepEqual([result.strong, result.hard], [["Складывает дроби — 88%"], ["Сравнивает дроби — 25%"]]);
  assert.equal(result.title, "Анализ СОР");
  assert.equal(result.stale, false);
});

test("a task with two criteria counts for both, and a row without points for none", () => {
  const sor = makeTest({ "Variant A": variant([question("q1"), question("q2")], [row(1, "Первый", 1), row(1, "", 2, "Дескриптор"), row(2, "Второй", 1), row(2, "Пустой", 0)], "soch") });
  const result = report(sor, [work("a", 25, { q1: 1, q2: 0 })]);
  assert.deepEqual([result.strong.sort(), result.hard], [["Дескриптор — 100%", "Первый — 100%"], ["Второй — 0%"]]);
  assert.equal(result.title, "Анализ СОЧ");
});

test("equal results keep the order of the table in both lists", () => {
  const four = ["q1", "q2", "q3", "q4", "q5"].map((id) => question(id));
  const sor = makeTest({ "Variant A": variant(four, ["Первый", "Второй", "Третий", "Четвёртый", "Пятый"].map((name, i) => row(i + 1, name, 1))) });
  const result = report(sor, [work("a", 60, { q1: 1, q2: 0, q3: 1, q4: 0, q5: 0.7 })]);
  assert.deepEqual(result.strong, ["Первый — 100%", "Третий — 100%", "Пятый — 70%"]);
  assert.deepEqual(result.hard, ["Второй — 0%", "Четвёртый — 0%"]);
});

test("a variant without a table does not hide the kind of the work, two kinds do", () => {
  const table = (kind) => variant([question("q1")], [row(1, "Первый", 1)], kind);
  const works = [work("a", 100, { q1: 1 }), work("b", 0, { q1: 0 }, { variant_name: "Variant B" })];
  assert.equal(report(makeTest({ "Variant A": table("soch"), "Variant B": variant([question("q1")]) }), works).title, "Анализ СОЧ");
  assert.equal(report(makeTest({ "Variant A": table("soch"), "Variant B": table("sor") }), works).title, "Анализ СОР/СОЧ");
});

test("the most points are shown only when every question of a work has points", () => {
  const scored = (id, ...points) => work(id, 100, {}, { result: { per_question: points.map((value, i) => ({ id: `q${i + 1}`, skill_tag: "", score: 1, points: value })) } });
  assert.equal(report(plainTest, [work("a", 100, { q1: 1, q2: 1 })]).max, "");
  assert.equal(facts(report(plainTest, [work("a", 100, { q1: 1, q2: 1 })]))["Максимальный балл"], undefined);
  assert.equal(report(plainTest, [scored("a", 2, undefined)]).max, "");
  assert.equal(facts(report(plainTest, [scored("a", 2, 3), work("b", 100, { q1: 1 })]))["Максимальный балл"], "5");
  assert.equal(report(plainTest, [scored("a", 2, 3), scored("b", 2, 5)]).max, "5–7");
});

test("a table that no longer fits the questions is left aside and said so", () => {
  const sor = makeTest({ "Variant A": variant(three, rubric.slice(0, 2)) });
  const result = report(sor, [work("a", 50, { q1: 1, q2: 0, q3: 1 })]);
  assert.equal(result.stale, true);
  assert.deepEqual([result.strong, result.hard], [["Т1 — 100%"], ["Т2 — 0%"]]);
});

test("without a table: by topic when every question has one, else by question", () => {
  const scores = { q1: 1, q2: 0, q3: 0 };
  assert.deepEqual(report(makeTest({ "Variant A": variant(three) }), [work("a", 33.33, scores)]).hard, ["Т2 — 0%", "Т1 — 50%"]);
  const some = [question("q1", "Т1"), question("q2"), question("q3", "", { question: "Сумма {a} и {b}" })];
  const result = report(makeTest({ "Variant A": variant(some) }), [work("a", 33.33, scores)]);
  assert.deepEqual([result.strong, result.hard], [["Вопрос 1: Текст q1 — 100%"], ["Вопрос 2: Текст q2 — 0%", "Вопрос 3 — 0%"]]);
  assert.equal(result.title, "Анализ СОР/СОЧ");
  // An essay or a dictation alone has nothing to compare.
  assert.deepEqual(sorLists(report(makeTest({ "Variant A": variant([question("q1")]) }), [work("a", 50, { q1: 0.5 })]), ru), []);
});

test("variants are counted together where the criterion is the same and named where it is not", () => {
  const a = variant([question("q1"), question("q2")], [row(1, "Общий", 1), row(2, "Только А", 1)]);
  const b = variant([question("q1"), question("q2")], [row(1, "Только Б", 1), row(2, "Общий", 1)]);
  const works = [work("a", 100, { q1: 1, q2: 1 }), work("b", 0, { q1: 0, q2: 0 }, { variant_name: "Variant B" })];
  const result = report(makeTest({ "Variant A": a, "Variant B": b }), works);
  assert.deepEqual(result.strong, ["Только А (Вариант A) — 100%"]);
  assert.deepEqual(result.hard, ["Только Б (Вариант B) — 0%", "Общий — 50%"]);
  // A variant without a table takes the whole report to the questions, unless nobody had it.
  const mixed = makeTest({ "Variant A": a, "Variant B": variant([question("q1"), question("q2")]) });
  assert.match(report(mixed, works).hard[0], /^Вопрос 1 \(Вариант B\)/);
  assert.deepEqual(report(mixed, works.slice(0, 1)).hard, []);
  assert.equal(report(mixed, works.slice(0, 1)).strong.length, 2);
});

test("with totals typed by the teacher no percentage is made up from the missing scores", () => {
  const byHand = (id, mark) => work(id, mark, {}, { answers: { q1: "да", q2: "не знаю" }, result: { manually_reviewed_by: "t", per_question_scoring: "unscored", per_question: [{ id: "q1", skill_tag: "", score: null, auto_score: 1, points: 2 }, { id: "q2", skill_tag: "", score: null, points: 3 }] } });
  const result = report(plainTest, [byHand("a", 60)]);
  assert.deepEqual([result.strong, result.unscored, result.max], [["Вопрос 1: Текст q1 — 100%"], ["Вопрос 2: Текст q2"], "5"]);
  // Full marks overrule the automatic ones, as in the topics of the analytics.
  assert.deepEqual(report(plainTest, [byHand("a", 100)]).unscored, []);
});

test("classes are never mixed unless the teacher asks; only a class list tells how many there are", () => {
  const options = { links: [link("l1", "c1"), link("l2", "c2")], classes: [group("c1", "7А", "a", "x"), group("c2", "7Ә", "b")] };
  const works = [work("a", 90), work("b", 20, {}, { link_id: "l2" })];
  const first = report(plainTest, works, { ...options, pick: "c1" });
  assert.deepEqual([first.classes, first.wrote, first.listed, levels(first).flat()], ["7А", 1, 2, ["a"]]);
  assert.equal(facts(first)["Выполнили работу"], "1 из 2");
  const all = report(plainTest, works, options);
  assert.deepEqual([all.classes, all.wrote, all.listed], ["7А, 7Ә", 2, 3]);
  const open = report(plainTest, works.slice(0, 1));
  assert.deepEqual([open.classes, open.listed, facts(open)["Класс"], facts(open)["Выполнили работу"]], ["", null, "7", "1"]);
});

test("a student counts once, with the latest work, and namesakes stay two", () => {
  const works = [work("old", 100, {}, { student_id: "a", student_name: "Ким Анна" }), work("new", 30, {}, { student_id: "a", student_name: "Ким Анна", submitted_at: "2026-10-28T09:00:00Z" }), work("b", 90, {}, { student_name: "Ким Анна" })];
  const result = report(plainTest, works);
  assert.deepEqual(levels(result), [["Ким Анна (b@school.kz)"], [], ["Ким Анна (new@school.kz)"]]);
  assert.deepEqual([result.wrote, result.summary.counted, result.summary.passed.percent], [2, 2, 50]);
  assert.equal(facts(result)["Дата сдачи"], "26.10.2026 – 28.10.2026");
});

test("the text for Word has every part, with lines where nothing is filled in", () => {
  const sor = makeTest({ "Variant A": variant(three, rubric) });
  const text = sorText(report(sor, [work("a", 57.14, { q1: 1, q2: 0, q3: 1 })]), sor, { subject: "Математика", difficulties: "Сравнение дробей", reasons: " ", plan: "" }, ru, day);
  assert.equal(text, `Анализ СОР
Класс: 7
Предмет: Математика
Название теста: СОР 1
Дата сдачи: 26.10.2026
Выполнили работу: 1
Качество знаний: 0% (доля оценок 4–5: 0 из 1)
Успеваемость: 100% (доля оценок 3–5: 1 из 1)

Уровни учебных достижений
Высокий (85–100%): 0 учеников
Средний (40–84%): 1 ученик — a
Низкий (0–39%): 0 учеников

Хорошо усвоено (65% и выше)
1. Складывает дроби — 100%

Вызвало затруднения (ниже 65%)
1. Сравнивает дроби — 0%

Затруднения учеников
Сравнение дробей

Причины затруднений
____________________

Планируемая работа
____________________`);
  assert.equal(report(sor, [work("a", 50, { q1: 1, q2: 0, q3: 1 })], { t: kk }).title, "БЖБ талдауы");
});
