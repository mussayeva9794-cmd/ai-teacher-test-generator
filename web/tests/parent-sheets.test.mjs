import test from "node:test";
import assert from "node:assert/strict";
import { numberedSheets, parentSheets } from "../lib/parent-sheets.ts";
import { classProgress } from "../lib/progress.ts";

const columns = ["t1", "t2", "t3"].map((id, i) => ({ id, title: `Тест ${i + 1}`, date: `2026-10-0${i + 1}T08:00:00Z` }));
const row = (name, cells, average = null, email = "s@school.kz") => ({ name, email, cells, average, trend: null });

test("the tests carry the date the class first handed them in, oldest first", () => {
  const members = [{ email: "a@school.kz", student_id: "s1" }, { email: "b@school.kz", student_id: "s2" }];
  const attempt = (test_id, student_id, submitted_at) => ({ test_id, student_id, percentage: 50, submitted_at });
  const data = classProgress(members, [{ id: "t1", title: "Дроби" }, { id: "t2", title: "Проценты" }], [
    attempt("t1", "s1", "2026-10-05T08:00:00Z"), attempt("t1", "s2", "2026-10-04T08:00:00+00:00"),
    attempt("t2", "s1", "2026-09-01T08:00:00Z"), attempt("t1", "outsider", "2026-01-01T08:00:00Z"),
  ]);
  assert.deepEqual(data.columns, [{ id: "t2", title: "Проценты", date: "2026-09-01T08:00:00Z" }, { id: "t1", title: "Дроби", date: "2026-10-04T08:00:00+00:00" }]);
  assert.deepEqual(parentSheets(data)[0].tests.map(({ title, date }) => [title, date]), [["Проценты", "2026-09-01T08:00:00Z"], ["Дроби", "2026-10-04T08:00:00+00:00"]]);
});

test("a real zero, a work awaiting review and a test not taken stay different", () => {
  const [sheet] = parentSheets({ columns, rows: [row("Ким Виктор", [0, "pending", null], 0)] });
  assert.deepEqual(sheet.tests.map(item => item.score), [0, "pending", null]);
  assert.equal(sheet.average, 0);
  assert.equal(sheet.change, null);
});

test("the class average counts checked works only and needs three of them", () => {
  const rows = [row("А", [40, 50, 10.4]), row("Б", [80, 70, 20.4]), row("В", ["pending", 90, 30.4]), row("Г", [null, "pending", null])];
  for (const sheet of parentSheets({ columns, rows })) assert.deepEqual(sheet.tests.map(item => item.classAverage), [null, 70, 20]);
});

test("the change is told by the first and last graded scores, as they are printed", () => {
  const change = cells => parentSheets({ columns, rows: [row("А", cells)] })[0].change;
  assert.deepEqual(change([45.4, "pending", 80]), { from: 45, to: 80 });
  assert.deepEqual(change([null, 70, 60]), { from: 70, to: 60 });
  assert.deepEqual(change([45.6, null, 46.4]), { from: 46, to: 46 });
  assert.equal(change([null, 70, "pending"]), null);
});

test("no sheet holds an email or anything about another student", () => {
  const rows = [row("Әбенова Іңкәр", [11, 22, 33], 22, "a@school.kz"), row(null, [44, 55, 66], 55, "b@school.kz"), row("c@school.kz", [77, 88, 99], 88, "c@school.kz")];
  const sheets = parentSheets({ columns, rows });
  sheets.forEach((sheet, index) => {
    const text = JSON.stringify({ ...sheet, tests: sheet.tests.map(({ score, classAverage }) => ({ score, classAverage })) });
    assert.doesNotMatch(text, /@/);
    if (index) assert.doesNotMatch(text, /Әбенова/);
  });
  assert.deepEqual(sheets.map(sheet => sheet.tests.map(item => item.score)), rows.map(item => item.cells));
  assert.deepEqual(sheets.map(sheet => sheet.name), ["Әбенова Іңкәр", null, null]);
});

test("namesakes and nameless students get a number the teacher can look up", () => {
  const rows = [row("Ахметов Нурлан", [1, 1, 1], 1, "a@school.kz"), row("Ахметов Нурлан", [2, 2, 2], 2, "b@school.kz"), row("Ким Виктор", [3, 3, 3], 3), row(null, [4, 4, 4], 4, "new@school.kz")];
  assert.deepEqual(parentSheets({ columns, rows }).map(sheet => sheet.numbered), [true, true, false, true]);
  assert.deepEqual(numberedSheets({ columns, rows }), [{ number: 1, email: "a@school.kz" }, { number: 2, email: "b@school.kz" }, { number: 4, email: "new@school.kz" }]);
});

test("an empty class has no sheets; a student without results still has one", () => {
  assert.deepEqual(parentSheets({ columns, rows: [] }), []);
  const [sheet] = parentSheets({ columns, rows: [row("Ким Виктор", [null, null, null])] });
  assert.deepEqual([sheet.average, sheet.change, sheet.tests.length], [null, null, 3]);
});
