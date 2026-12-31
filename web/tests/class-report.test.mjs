import test from "node:test";
import assert from "node:assert/strict";
import { classReport, reportText } from "../lib/class-report.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { makeVariants } from "../lib/make-variants.ts";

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
  // Rounding never hides a student, and the average is the one above the results.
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

test("one question of variants made by shuffling takes one place, counted over all answers", () => {
  const list = ["q1", "q2", "q3", "q4", "q5"].map(id => ({ ...questions[0], id, question: `Слово ${id}` }));
  const variants = makeVariants({ title: "Т", instructions: "", questions: list });
  // Scores by the question of variant A; the answers come in the order of the work's own variant.
  const done = (letter, scores) => {
    const name = `Variant ${letter}`;
    return { ...work(50, [], name), result: { per_question: variants[name].questions.map(({ id }) => ({ id, score: scores[id.slice(0, 2)] ?? 1, requires_manual_review: false })) } };
  };
  // q1: three zeros in A, full marks in B and in C are 40% of five answers, not the 67% between three variants.
  const attempts = [done("A", { q1: 0, q3: 0.5 }), done("A", { q1: 0 }), done("A", { q1: 0 }), done("B", { q2: 0.5 }), done("C", { q2: 0 })];
  const { worst } = classReport(row(variants), attempts);
  assert.deepEqual(worst.map(item => [item.text, item.percent, item.graded]), [["Слово q1", 40, 5], ["Слово q2", 70, 5], ["Слово q3", 90, 5]]);
  const place = letter => variants[`Variant ${letter}`].questions.findIndex(({ id }) => id.startsWith("q1")) + 1;
  // Nobody took variant D, so it is not named.
  assert.ok(reportText(classReport(row(variants), attempts), row(variants), dictionaries.ru, day => day)
    .includes(`Вопрос 1 (Вариант A), Вопрос ${place("B")} (Вариант B), Вопрос ${place("C")} (Вариант C). Решили в среднем на 40% (проверено: 5): Слово q1`));
  // Reworded in one variant, it is another question there.
  const edited = structuredClone(variants);
  edited["Variant A"].questions[0].question = "Другой текст";
  assert.deepEqual(classReport(row(edited), attempts).worst.map(item => [item.text, item.percent, item.graded, item.also.length]), [["Другой текст", 0, 3, 0], ["Слово q2", 70, 5, 2], ["Слово q3", 90, 5, 2]]);
});

test("the copied text has every number, the right plurals and dates, and no names or formulas", () => {
  const attempts = [[90, 24], [50, 26], [50, 22], [null, 20]].map(([percentage, day]) => ({ ...work(percentage, [1, 0, 1]), submitted_at: `2026-10-${day}T09:00:00Z` }));
  const test = question => row({ "Variant A": { questions: questions.map(item => ({ ...item, question })) } });
  const text = (locale, question) => reportText(classReport(test(question), attempts), test(question), dictionaries[locale], day => day.slice(8, 10));
  const [head, counted, bands, shares, worst] = text("ru", ` а \n\n${"б".repeat(89)}\n`).split("\n\n");
  assert.equal(head, "Анализ работы\nТест: Дроби\nАлгебра · 5 класс\nСдано: 22 – 26");
  assert.equal(counted, "Учтены 3 работы\nЕщё 1 работа ждёт проверки учителя и не учтена в оценках.");
  assert.equal(bands, "Оценка 5 (85–100%): 1 ученик\nОценка 4 (65–84%): 0 учеников\nОценка 3 (40–64%): 2 ученика\nОценка 2 (0–39%): 0 учеников");
  assert.match(shares, /^Средний результат: 63.33%\nКачество знаний: 33% \(.*1 из 3\)\nУспеваемость: 100% \(.*3 из 3\)$/);
  assert.match(worst, /:\nВопрос 2\. Решили в среднем на 0% \(проверено: 4\): а б{88}…\nЗдесь учтены .*$/);
  for (const code of ["$\\frac{1}{2}$", "{a} см", "{v_0}"]) assert.match(text("ru", `Сторона ${code}`), /\(проверено: 4\)\nЗдесь/);
  for (const locale of ["ru", "kk", "en"]) assert.doesNotMatch(text(locale, "x"), /Айгерим|undefined|false/);
});
