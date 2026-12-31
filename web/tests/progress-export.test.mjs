import test from "node:test";
import assert from "node:assert/strict";
import { printedName, progressCsv, progressFileName, progressPages, progressSheet, shownScore, trendLabel } from "../lib/progress-export.ts";
import { classProgress } from "../lib/progress.ts";

const words = { student: "Ученик", email: "Почта", average: "Среднее", trend: "Динамика", pending: "на проверке", truncated: "Показаны только последние 100 тестов." };
const columns = [{ id: "t1", title: "Дроби" }, { id: "t2", title: "Бөлшектер: қосу" }, { id: "t3", title: "Проценты" }];
const row = (name, cells, average = null, trend = null, email = "s@school.kz") => ({ name, email, cells, average, trend });

test("one row per student and one column per test, in the order of the screen", () => {
  const rows = [row("Әбенова Іңкәр", [40, null, 90], 65, 50, "a@school.kz"), row(null, [null, null, null], null, null, "new@school.kz"), row("Ким Виктор", [80, "pending", 60], 70, -20, "k@school.kz")];
  assert.deepEqual(progressSheet({ columns, rows }, words), [
    ["Ученик", "Почта", "1. Дроби", "2. Бөлшектер: қосу", "3. Проценты", "Среднее (%)", "Динамика"],
    ["Әбенова Іңкәр", "a@school.kz", 40, "", 90, 65, 50],
    ["new@school.kz", "new@school.kz", "", "", "", "", ""],
    ["Ким Виктор", "k@school.kz", 80, "на проверке", 60, 70, -20],
  ]);
});

test("a test not taken is empty, while a real zero stays 0", () => {
  const [, zero] = progressSheet({ columns, rows: [row("А", [0, null, 0], 0, 0)] }, words);
  assert.deepEqual(zero.slice(2), [0, "", 0, 0, 0]);
});

test("fractional scores are the whole numbers of the screen, so no decimal separator can go wrong", () => {
  const members = [{ email: "a@school.kz", student_id: "s1", full_name: "Асель" }];
  const attempts = [66.67, 12.5, 99.4].map((percentage, i) => ({ test_id: `t${i + 1}`, student_id: "s1", percentage, submitted_at: `2026-10-0${i + 1}T08:00:00Z` }));
  const data = classProgress(members, columns, attempts);
  const [, asel] = progressSheet(data, words);
  assert.deepEqual(asel.slice(2), [...data.rows[0].cells.map(shownScore), data.rows[0].average, data.rows[0].trend]);
  assert.deepEqual(asel.slice(2), [67, 13, 99, 60, 33]);
});

test("the file has a byte order mark, semicolons, and quoted, formula-safe text", () => {
  const csv = progressCsv({ columns: [{ id: "t1", title: 'Тест; "А", часть 1' }], rows: [row('=HYPERLINK("x")', [45], 45, -5), row("Қасым; Ұлы", [null], null, null, "+k@school.kz")] }, words);
  assert.equal(csv, [
    '\ufeff"Ученик";"Почта";"1. Тест; ""А"", часть 1";"Среднее (%)";"Динамика"',
    '"\'=HYPERLINK(""x"")";"s@school.kz";"45";"45";"-5"',
    '"Қасым; Ұлы";"\'+k@school.kz";"";"";""',
  ].join("\n"));
});

test("a shortened table says so in the file", () => {
  const sheet = progressSheet({ columns, rows: [row("А", [1, 2, 3], 2, 2)], truncated: true }, words);
  assert.deepEqual(sheet.slice(2), [[], [words.truncated]]);
});

test("the file name holds the class and the date and only safe characters", () => {
  assert.equal(progressFileName("Успеваемость", "7А", "31.12.2026"), "Успеваемость 7А 31.12.2026.csv");
  assert.equal(progressFileName("Үлгерім", ' ..7/"Ә":\\<|>*?\n\u202E ', "31.12.2026"), "Үлгерім 7 Ә 31.12.2026.csv");
  assert.equal(progressFileName("Үлгерім", "???", "31.12.2026"), "Үлгерім 31.12.2026.csv");
});

test("the trend reads as on screen", () => {
  assert.deepEqual([35, -20, 0, null].map(trendLabel), ["+35", "−20", "＝", "—"]);
});

test("printed tables hold every test once, at most 12 across", () => {
  assert.deepEqual(progressPages(3), [[0, 1, 2]]);
  assert.deepEqual(progressPages(13).map(page => page.length), [7, 6]);
  for (let tests = 1; tests <= 100; tests += 1) {
    const pages = progressPages(tests);
    assert.deepEqual(pages.flat(), Array.from({ length: tests }, (_, i) => i));
    assert.ok(pages.every(page => page.length && page.length <= 12), String(tests));
  }
});

test("on paper only namesakes and nameless students get an email", () => {
  const rows = [row("Ахметов Нурлан", [], null, null, "a@school.kz"), row("Ахметов Нурлан", [], null, null, "b@school.kz"), row("Ким Виктор", []), row(null, [], null, null, "new@school.kz")];
  assert.deepEqual(rows.map(item => printedName(item, rows)), ["Ахметов Нурлан (a@school.kz)", "Ахметов Нурлан (b@school.kz)", "Ким Виктор", "new@school.kz"]);
});
