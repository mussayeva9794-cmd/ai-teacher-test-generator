import test from "node:test";
import assert from "node:assert/strict";
import { classReport, reportText } from "../lib/class-report.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const questions = ["q1", "q2", "q3"].map(id => ({ id, type: "short_answer", question: `Текст ${id}`, correct_answer: "да", explanation: "", skill_tag: "" }));
const row = (variants = { "Variant A": { questions } }) => ({ title: "Дроби", topic: "Алгебра", grade_level: "5 класс", language: "russian", variants });
const work = (percentage, scores = [1, 1, 1], variant_name = "Variant A") => ({
  id: "a", student_name: "Айгерим", variant_name, percentage, answers: {}, submitted_at: "2026-10-24T09:00:00Z",
  result: { per_question: scores.map((score, i) => ({ id: `q${i + 1}`, score, requires_manual_review: score === null })) },
});
const report = (...percentages) => classReport(row(), percentages.map(value => work(value)));

test("bands follow schoolGrade on the exact result, and works awaiting review are left out", () => {
  const result = report(100, 85, 84.99, 65, 64.99, 40, 39.99, 0, null);
  assert.deepEqual(result.bands.map(band => [band.grade, band.from, band.to, band.count]), [[5, 85, 100, 2], [4, 65, 84, 2], [3, 40, 64, 2], [2, 0, 39, 2]]);
  assert.deepEqual([result.counted, result.pending, result.average], [8, 1, 60]);
  assert.deepEqual([result.quality, result.passed], [{ count: 4, percent: 50 }, { count: 6, percent: 75 }]);
  assert.deepEqual([report(null), report()], [null, null]);
});

test("rounding never hides a student and the average matches the one above the results", () => {
  assert.equal(report(...Array(299).fill(90), 0).passed.percent, 99);
  assert.equal(report(...Array(299).fill(0), 90).quality.percent, 1);
  assert.equal(report(1.01, 1).average, 1.01, "a half goes up, as in SQL");
});

test("the worst questions have the numbers of the class analytics", () => {
  const variants = { "Variant A": { questions }, "Variant B": { questions } };
  const attempts = [work(50, [1, 0, 0.5]), work(null, [1, 0, null]), work(20, [0.2, 0.4, 0], "Variant B")];
  const { worst } = classReport(row(variants), attempts);
  assert.deepEqual(worst.map(item => [item.variant, item.number, item.percent, item.graded]), [["Variant A", 2, 0, 2], ["Variant B", 3, 0, 1], ["Variant B", 1, 20, 1]]);
  assert.deepEqual(report(100, 100).worst, []);
  // One blank answer among answers the teacher marked only in the total, and a work of one question.
  assert.deepEqual(classReport(row(), [work(90, [1, 1, 0]), work(90, [1, 1, null]), work(90, [1, 1, null])]).worst, []);
  assert.deepEqual(classReport(row({ "Variant A": { questions: [questions[0]] } }), [work(50, [0.5])]).worst, []);
});

test("a cut text keeps its formulas whole, and the dates run from the first work to the last", () => {
  const long = `${"а".repeat(85)} $\\frac{1}{2}$ + ${"б".repeat(20)}`;
  const one = row({ "Variant A": { questions: [{ ...questions[0], question: long }, questions[1]] } });
  const result = classReport(one, ["24", "26", "22"].map(day => ({ ...work(50, [0, 1]), submitted_at: `2026-10-${day}T09:00:00Z` })));
  assert.equal(result.worst[0].text, `${"а".repeat(85)} $\\frac{1}{2}$ +…`);
  assert.match(reportText(result, one, dictionaries.ru, day => day.slice(8, 10)), /Сдано: 22 – 26\n/);
});

test("the copied text has every number, the right plurals and no names", () => {
  const attempts = [work(90), work(50, [1, 0, 1]), work(null)];
  const text = locale => reportText(classReport(row(), attempts), row(), dictionaries[locale], () => "24.10.2026");
  assert.equal(text("ru").split("\n\n").slice(0, 3).join("\n"), "Анализ работы\nТест: Дроби\nАлгебра · 5 класс\nСдано: 24.10.2026\nУчтены 2 работы\nЕщё 1 работа ждёт проверки учителя и не учтена в оценках.\nОценка 5 (85–100%): 1 ученик\nОценка 4 (65–84%): 0 учеников\nОценка 3 (40–64%): 1 ученик\nОценка 2 (0–39%): 0 учеников");
  assert.match(text("ru"), /Средний результат: 70%\nКачество знаний: 50% \(.*1 из 2\)\nУспеваемость: 100% \(.*2 из 2\)\n\n.*:\nВопрос 2\. Решили в среднем на 67% \(проверено: 3\): Текст q2/);
  for (const locale of ["ru", "kk", "en"]) assert.doesNotMatch(text(locale), /Айгерим|undefined|false/);
});
