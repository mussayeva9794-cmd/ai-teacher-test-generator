import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { markGroups, markList } from "../lib/mark-list.ts";
import { hardestItems, itemAverage, itemCsv, itemFooter, itemNotes, itemTables, itemText, itemTotals } from "../lib/item-analysis.ts";

const { ru } = dictionaries;
const day = (value) => value.slice(0, 10).split("-").reverse().join(".");
const question = (id, extra = {}) => ({ id, type: "short_answer", question: `Текст ${id}`, correct_answer: "да", explanation: "", skill_tag: "", ...extra });
const questions = [question("q1", { skill_tag: "Дроби" }), question("q2"), question("q3")];
const one = { "Variant A": { title: "", instructions: "", questions } };
/** scores: [score, points]; null for an answer the teacher still has to score. */
const work = (id, name, percentage, scores, extra = {}) => ({
  id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, answers: {}, submitted_at: "2026-10-26T09:00:00Z",
  result: { per_question: Object.entries(scores).map(([key, [score, points]]) => ({ id: key, skill_tag: "", score: score ?? 0, requires_manual_review: score === null, ...(points === undefined ? {} : { points }) })) }, ...extra,
});
const link = (id, class_id) => ({ id, class_id, is_active: true, variant_name: "Variant A", created_at: "2026-10-20T09:00:00Z", settings: null });
const group = (id, name, ...members) => ({ id, name, is_active: true, web_class_members: members.map(([student_id, email]) => ({ student_id, email })) });
const tables = (attempts, { variants = one, links = [link("l1", null)], classes = [] } = {}) => itemTables(variants, attempts, links, classes, ru);
const footer = (table) => itemFooter(table, ru).map(([, cells]) => cells);

test("cells hold points, and the class rows add them up", () => {
  const [table, ...rest] = tables([work("b", "Болат", 50, { q1: [0.5, 1], q2: [0, 2], q3: [1, 2] }), work("a", "Айгерим", 100, { q1: [1, 1], q2: [1, 2], q3: [1, 2] })]);
  assert.equal(rest.length, 0);
  assert.deepEqual(table.rows.map((row) => [row.name, ...row.cells, ...itemTotals(row)]), [["Айгерим", 1, 2, 2, "5", "5", "100"], ["Болат", 0.5, 0, 2, "2.5", "5", "50"]]);
  assert.deepEqual(table.columns.map(({ number, max }) => [number, max]), [[1, "1"], [2, "2"], [3, "2"]]);
  assert.deepEqual(footer(table), [["1.5", "2", "4"], ["2", "4", "4"], ["75", "50", "100"]]);
  assert.equal(table.average, 75);
  assert.deepEqual(itemNotes(table, ru), []);
  assert.deepEqual([table.className, table.variant], [null, null]);
});

test("an answer without a score is never a zero, in the row, the class rows or the percentage", () => {
  const pending = work("a", "Айгерим", null, { q1: [1], q2: [null], q3: [1] });
  const [table] = tables([pending, work("b", "Болат", 66.67, { q1: [1], q2: [1], q3: [0] })]);
  assert.deepEqual([...table.rows[0].cells.map(itemText), ...itemTotals(table.rows[0])], ["1", "…", "1", "…", "…", "…"]);
  assert.deepEqual(footer(table), [["2", "…", "1"], ["2", "…", "2"], ["100", "…", "50"]]);
  assert.equal(itemAverage(table, ru), "Средний результат проверенных работ: 66.67%");
  assert.deepEqual(itemNotes(table, ru), [ru.itemAnalysis.pendingNote]);
  const [alone] = tables([pending]);
  assert.deepEqual(footer(alone).map((cells) => cells[1]), ["…", "…", "…"]);
  assert.equal(itemAverage(alone, ru), "");
});

test("with a total typed by the teacher only the percentage is known", () => {
  const byHand = work("a", "Айгерим", 90, {});
  byHand.result = { manually_reviewed_by: "t", per_question_scoring: "unscored", per_question: [{ id: "q1", score: null, auto_score: 1 }, { id: "q2", score: null }] };
  byHand.answers = { q2: "не знаю" };
  const [table] = tables([byHand]);
  assert.deepEqual([...table.rows[0].cells.map(itemText), ...itemTotals(table.rows[0])], ["1", "…", "", "", "90"]);
  assert.deepEqual(itemNotes(table, ru), [ru.itemAnalysis.pendingNote, ru.itemAnalysis.totalNote]);
});

test("removed and missing questions follow the heat map, with its numbers and percentages", () => {
  const attempts = [work("a", "Айгерим", 50, { q1: [1], old: [0] }), work("b", "Болат", 50, { q1: [0], q3: [1] }), work("c", "Дана", 100 / 3, { q1: [1], q2: [0], q3: [0] })];
  const [table] = tables(attempts);
  const heat = analyzeVariant("Variant A", attempts, questions);
  assert.deepEqual(table.columns.map(({ id, number, percent }) => [id, number, percent]), heat.questions.map(({ id, number, average }) => [id, number, Math.round(average * 100)]));
  assert.deepEqual(table.rows[0].cells, [1, "absent", "absent", 0]);
  assert.deepEqual(itemTotals(table.rows[0]), ["1", "2", "50"]);
  assert.deepEqual(itemNotes(table, ru), [ru.itemAnalysis.absentNote]);
});

test("every class and variant has its own table, and the numbers of questions do not shift", () => {
  const variants = { ...one, "Variant B": one["Variant A"] };
  const links = [link("l10", "c10"), link("l7", "c7"), link("open", null)];
  const classes = [group("c10", "10А"), group("c7", "7Ә")];
  const attempts = [
    work("a", "А", 100, { q1: [1] }, { link_id: "l10" }), work("b", "Б", 0, { q1: [0], x1: [0] }, { link_id: "l7" }),
    work("c", "В", 50, { q1: [1], x2: [0] }, { link_id: "l7", submitted_at: "2026-10-27T09:00:00Z" }), work("d", "Г", 100, { q1: [1] }, { link_id: "l7", variant_name: "Variant B" }), work("e", "Д", 100, { q1: [1] }, { link_id: "open" }),
  ];
  const all = tables(attempts, { variants, links, classes });
  assert.deepEqual(all.map((table) => [table.className, table.variant, table.rows.length]), [["7Ә", "Variant A", 2], ["7Ә", "Variant B", 1], ["10А", "Variant A", 1], ["Без класса", "Variant A", 1]]);
  assert.deepEqual(all.map((table) => table.columns[0].percent), [50, 100, 100, 100]);
  assert.deepEqual(all[0].columns.map((column) => column.number), [1, 4, 5]);
  assert.deepEqual(all[0].dates.map(day), ["26.10.2026", "27.10.2026"]);
  assert.deepEqual(tables([]), []);
});

test("points that differ between links are shown as a range, and a task without points has no percentage", () => {
  const [table] = tables([work("a", "А", 100, { q1: [1, 1], q2: [1, 0] }), work("b", "Б", 0, { q1: [0, 3], q2: [0, 0] })]);
  assert.deepEqual(table.columns.map((column) => column.max), ["1–3", "0"]);
  assert.deepEqual(footer(table), [["1", "0"], ["4", "0"], ["25", ""]]);
  assert.deepEqual(hardestItems(table).map((column) => column.id), ["q1"]);
});

test("students are in alphabetical order, namesakes are told apart by email", () => {
  const score = { q1: [1] };
  const [table] = tables([work("a", "Ысқақ", 100, score), work("b", "Үсен", 100, score), work("c", "Ким", 100, score), work("d", "Ким", 100, score), work("e", " ", 100, score, { student_email: null })]);
  assert.deepEqual(table.rows.map((row) => row.name), ["Без имени", "Ким (c@school.kz)", "Ким (d@school.kz)", "Үсен", "Ысқақ"]);
});

test("the hardest questions come first; those nobody missed or some answers have no score for are left out", () => {
  const [table] = tables([
    work("a", "А", 50, { q1: [0.5], q2: [0], q3: [1], q4: [0] }), work("b", "Б", null, { q1: [0.5], q2: [0.5], q3: [1], q4: [null] }), work("c", "В", null, { q1: [0.5], q2: [0], q3: [1], q4: [null] }),
  ], { variants: { "Variant A": { questions: [...questions, question("q4")] } } });
  assert.deepEqual(hardestItems(table).map(({ number, percent, topic }) => [number, percent, topic]), [[2, 17, ""], [1, 50, "Дроби"]]);
  assert.deepEqual(hardestItems(tables([work("a", "А", 0, { q1: [0] })])[0]), []);
});

test("the file opens in Excel with Russian settings and runs no formulas", () => {
  const attempts = [work("a", '=HYPERLINK("x")', 62.5, { q1: [0.25, 1], q2: [1, 1] }), work("b", "Ким; Виктор", null, { q1: [1, 1], q2: [null, 1] })];
  assert.equal(itemCsv(tables(attempts), 'СОР "Дроби"', ru, day), [
    '\ufeff"Поэлементный анализ: СОР ""Дроби"""', "", '"Сдано: 26.10.2026"',
    '"№";"Ученик";"1";"2";"Балл";"Максимальный балл";"%"',
    '"";"Максимальный балл";"1";"1";"";"";""',
    `"1";"'=HYPERLINK(""x"")";"0,25";"1";"1,25";"2";"62,5"`,
    '"2";"Ким; Виктор";"1";"…";"…";"…";"…"',
    '"";"Набрано классом";"1,25";"…";"";"";""',
    '"";"Можно было набрать";"2";"…";"";"";""',
    '"";"Выполнение, %";"63";"…";"";"";""',
    '"Средний результат проверенных работ: 62,5%"',
    `"${ru.itemAnalysis.pendingNote}"`,
  ].join("\n"));
});

test("a few right answers among many without a score do not make a question look easy", () => {
  // The teacher typed only the total of eight works: their wrong short answers have no score of their own.
  const typed = Array.from({ length: 8 }, (_, i) => ({ ...work(`w${i}`, `Ученик ${i}`, 20, {}), answers: { q1: "да", q2: "нет" },
    result: { manually_reviewed_by: "t", per_question_scoring: "unscored", per_question: [{ id: "q1", score: null, auto_score: 0 }, { id: "q2", score: null }] } }));
  const [table] = tables([work("a", "А", 50, { q1: [0], q2: [1] }), work("b", "Б", 50, { q1: [0], q2: [1] }), ...typed]);
  assert.deepEqual(footer(table), [["0", "…"], ["10", "…"], ["0", "…"]]);
  assert.deepEqual(hardestItems(table).map((column) => column.id), ["q1"]);
  // Only a wrong answer without a score keeps a question out, however few they are.
  const [half] = tables([work("a", "А", 0, { q1: [0], q2: [0] }), work("b", "Б", 0, { q1: [0], q2: [0] }), typed[0]]);
  assert.deepEqual(hardestItems(half).map((column) => column.id), ["q1"]);
});

test("a student is in the class the mark list puts them in, whatever link they used", () => {
  const classes = [group("c7", "7А", ["a", "a@school.kz"], [null, "B@School.kz"], ["both", "both@school.kz"]), group("c8", "Кружок", ["both", "both@school.kz"])];
  const links = [link("l7", "c7"), link("l8", "c8"), link("mail", null)];
  const score = { q1: [1] };
  const attempts = [
    work("a", "Асем", 100, score, { link_id: "mail" }), work("b", "Берик", 100, score, { link_id: "mail" }), work("guest", "Гость", 100, score, { link_id: "l7" }),
    work("both", "Дана", 0, { q1: [0] }, { link_id: "l8" }), work("x", "Чужой", 100, score, { link_id: "mail" }), work("y", "Без ссылки", 100, score, { link_id: "gone" }),
  ];
  const all = tables(attempts, { links, classes });
  // A student of two classes is in the table of each, as in the mark list.
  assert.deepEqual(all.map((table) => [table.className, table.rows.map((row) => row.name)]), [["7А", ["Асем", "Берик", "Гость", "Дана"]], ["Кружок", ["Дана"]], ["Без класса", ["Без ссылки", "Чужой"]]]);
  const groups = markGroups(links, classes, attempts);
  for (const [i, chosen] of groups.filter((item) => !item.link).entries()) {
    assert.deepEqual(all[i].rows.map((row) => row.key), markList(attempts, groups, chosen, one, "").filter((row) => row.state !== "missing").map((row) => row.key));
  }
});

test("the average of checked works stands apart from the percentages by question", () => {
  const [table] = tables([work("a", "А", 50, { q1: [0], q2: [1] }), work("b", "Б", null, { q1: [1], q2: [null] })]);
  for (const t of Object.values(dictionaries)) {
    const lines = itemCsv([table], "СОР", t, day).split("\n");
    assert.ok(lines.includes(`"${t.itemAnalysis.average}: 50%"`));
    assert.match(lines.find((line) => line.startsWith(`"";"${t.itemAnalysis.percent}"`)), /;"50";"…";"";"";""$/);
  }
});
