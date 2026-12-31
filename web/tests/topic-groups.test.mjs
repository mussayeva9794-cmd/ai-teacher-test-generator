import test from "node:test";
import assert from "node:assert/strict";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { topicGroups, topicText } from "../lib/topic-groups.ts";

const question = (id, skill_tag) => ({ id, type: "multiple_choice", question: id, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag });
const variant = (...tags) => ({ title: "", instructions: "", questions: tags.map((tag, i) => question(`q${i + 1}`, tag)) });
/** scores: a number, or null for an answer that waits for the teacher. */
const work = (name, tags, scores, extra = {}) => ({
  id: name, student_id: name, student_name: name, student_email: null, variant_name: "Variant A", percentage: 50,
  answers: Object.fromEntries(scores.map((score, i) => [`q${i + 1}`, score === 1 ? "да" : "нет"])),
  result: { per_question: tags.map((skill_tag, i) => ({ id: `q${i + 1}`, skill_tag, score: scores[i] ?? 0, requires_manual_review: scores[i] === null })) },
  ...extra,
});
const groups = (variants, works) => topicGroups(variants, works, "Без имени");
const brief = topics => topics.map(({ name, percent, students }) => [name, percent, students]);
const two = ["Дроби", "Дроби", "Углы", "Углы"];
const A = { "Variant A": variant(...two) };

test("topics come weakest first with the students below half of the points; the others are kept apart", () => {
  const tags = [...two, "Числа", "Числа"], variants = { "Variant A": variant(...tags) };
  const data = groups(variants, [work("Болат", tags, [1, 0, 0, 0, 1, 1]), work("Әлия", tags, [0, 0, 0, 0, 1, 1]), work("Айгерим", tags, [1, 1, 1, 0.5, 1, 0])]);
  assert.deepEqual(brief(data.groups), [["Углы", 25, ["Әлия", "Болат"]], ["Дроби", 50, ["Әлия"]]], "exactly half is not less than half");
  assert.deepEqual(brief(data.rest), [["Числа", 83, []]]);
  assert.deepEqual(data.groups.map(({ questions, graded, unscored }) => [questions, graded, unscored]), [["2", 3, 0], ["2", 3, 0]]);
  assert.equal(data.unlabelled, false);
});

test("the topics of all variants are merged whatever the case and spaces", () => {
  const b = ["  сложение   ДРОБЕЙ ", "Углы", "Углы", "Углы"], a = ["Сложение дробей", "Сложение дробей", "Углы", "Углы"];
  const variants = { "Variant A": variant(...a), "Variant B": variant(...b), "Variant C": variant("Никто не сдавал", "Углы") };
  const data = groups(variants, [work("Анна", a, [0, 0, 1, 1]), work("Борис", b, [0, 1, 1, 0], { variant_name: "Variant B" })]);
  assert.deepEqual(brief(data.groups), [["Сложение дробей", 0, ["Анна", "Борис"]]]);
  assert.equal(data.groups[0].questions, "1–2");
  assert.deepEqual(data.rest.map(({ name, percent, questions }) => [name, percent, questions]), [["Углы", 80, "2–3"]]);
});

test("the order a student got changes nothing", () => {
  const plain = work("Анна", two, [0, 0, 1, 1]);
  const shuffled = { ...plain, result: { per_question: plain.result.per_question.toReversed() } };
  assert.deepEqual(groups(A, [shuffled]), groups(A, [plain]));
  assert.deepEqual(brief(groups(A, [shuffled]).groups), [["Дроби", 0, ["Анна"]]], "a single student is enough");
});

test("answers without a score are left out and counted, never taken for zero", () => {
  const data = groups(A, [work("Анна", two, [1, null, null, null]), work("Борис", two, [0, null, null, null])]);
  assert.deepEqual(data.groups.map(({ name, percent, unscored, graded, students }) => [name, percent, unscored, graded, students]), [["Дроби", 50, 2, 2, ["Борис"]]]);
  assert.deepEqual(data.rest.map(({ name, percent, unscored }) => [name, percent, unscored]), [["Углы", null, 4]]);
  const text = topicText(data, "", dictionaries.ru);
  assert.match(text, /Не учтены ответы без отдельной оценки: 2/);
  assert.match(text, /не оценены отдельно: Углы\./);
  assert.doesNotMatch(text, /Углы \(/);
});

test("an unanswered question is a zero, like in the class analytics", () => {
  const blank = work("Анна", two, [1, 0, 0, 0], { answers: { q1: "да" } });
  assert.deepEqual(brief(groups(A, [blank]).groups), [["Углы", 0, ["Анна"]]]);
});

test("a total set by the teacher keeps the automatic marks, and full marks clear the student", () => {
  const reviewed = (name, percentage) => {
    const plain = work(name, two, [0, 0, 1, null]);
    const per_question = plain.result.per_question.map(row => ({ id: row.id, skill_tag: row.skill_tag, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) }));
    return { ...plain, percentage, result: { manually_reviewed_by: "t", per_question } };
  };
  const written = { "Variant A": { ...A["Variant A"], questions: A["Variant A"].questions.map(item => item.id === "q4" ? { ...item, type: "short_answer", options: undefined } : item) } };
  const data = groups(written, [reviewed("Анна", 40), reviewed("Борис", 100)]);
  assert.deepEqual(brief(data.groups), [["Дроби", 50, ["Анна"]]]);
  assert.deepEqual(data.rest.map(({ percent, unscored }) => [percent, unscored]), [[100, 1]]);
});

/** The work after the teacher typed only the total. */
const byTotal = (plain, percentage) => ({ ...plain, percentage, result: { manually_reviewed_by: "t", per_question_scoring: "unscored", per_question: plain.result.per_question.map(row => ({ ...row, score: null, auto_score: row.score })) } });

test("full marks from the teacher that overrule automatic ones are mentioned, also in the copied text", () => {
  const note = /У работ, которым учитель поставил 100%, все ответы считаются верными\.$/;
  const data = groups(A, [byTotal(work("Анна", two, [0, 0, 1, 1]), 100)]);
  assert.deepEqual([data.fullMarks, data.groups, brief(data.rest)], [true, [], [["Дроби", 100, []], ["Углы", 100, []]]]);
  assert.match(topicText(data, "", dictionaries.ru), note);
  for (const [scores, percentage] of [[[1, 1, 1, 1], 100], [[0, 0, 1, 1], 90]]) {
    const other = groups(A, [byTotal(work("Анна", two, scores), percentage)]);
    assert.equal(other.fullMarks, false, "nothing was overruled");
    assert.doesNotMatch(topicText(other, "", dictionaries.ru), note);
  }
});

test("a topic worth no points is not called ungraded, whether or not its answers are scored", () => {
  for (const score of [0, null]) {
    const free = work("Анна", two, [0, 0, score, score]);
    free.result.per_question.forEach((row, i) => { row.points = i < 2 ? 1 : 0; });
    const other = work("Борис", [...two, "Числа"], [1, 1, 1, 1, 1]);
    other.result.per_question.forEach((row, i) => { row.points = [1, 1, 0, 0, 1][i]; });
    const data = groups(A, [free, other]);
    assert.deepEqual([brief(data.groups), brief(data.rest)], [[["Дроби", 50, ["Анна"]]], [["Числа", 100, []]]]);
    assert.doesNotMatch(topicText(data, "", dictionaries.ru), /Углы|не оценены отдельно/);
  }
  const nothing = work("Анна", two, [0, 0, 0, 0]);
  nothing.result.per_question.forEach(row => { row.points = 0; });
  assert.equal(groups(A, [nothing]), null);
});

test("a dictation in a work with a total set by the teacher is not judged by its automatic mark", () => {
  const tags = ["Диктант", "Эссе"];
  const plain = work("Анна", tags, [0, null]);
  plain.result.per_question[0].dictation = { mistakes: [] };
  const reviewed = byTotal(plain, 90);
  delete reviewed.result.per_question[1].auto_score;
  const questions = [{ ...question("q1", "Диктант"), type: "dictation" }, { ...question("q2", "Эссе"), type: "essay" }];
  const data = groups({ "Variant A": { ...variant(), questions } }, [reviewed]);
  assert.deepEqual(data.groups, []);
  assert.deepEqual(data.rest.find(topic => topic.name === "Диктант").unscored, 1);
  assert.equal(data.rest.find(topic => topic.name === "Диктант").percent, null);
  // Before the teacher's total the dictation still counts.
  assert.deepEqual(brief(groups({ "Variant A": { ...variant(), questions } }, [plain]).groups), [["Диктант", 0, ["Анна"]]]);
});

test("points of a summative table weigh the questions, and a task without points adds nothing", () => {
  const weighted = work("Анна", two, [1, 0, 1, 0]);
  weighted.result.per_question.forEach((row, i) => { row.points = [1, 3, 2, 0][i]; });
  const data = groups(A, [weighted]);
  assert.deepEqual([brief(data.groups), brief(data.rest)], [[["Дроби", 25, ["Анна"]]], [["Углы", 100, []]]]);
});

test("several works of one student are counted together and the name is given once", () => {
  const works = [work("Анна", two, [0, 0, 1, 1]), work("Анна", two, [1, 0, 1, 1], { id: "second" })];
  const [topic] = groups(A, works).groups;
  assert.deepEqual([topic.percent, topic.graded, topic.students], [25, 1, ["Анна"]]);
});

test("namesakes are told apart by email, and a student without a name is still listed", () => {
  const person = (id, student_name, student_email) => work(id, two, [0, 0, 1, 1], { student_name, student_email });
  const [topic] = groups(A, [person("1", "Анна", "a1@example.com"), person("2", "анна ", "a2@example.com"), person("3", "Борис", "b@example.com"), person("4", " ", "v@example.com"), person("5", "", null)]).groups;
  assert.deepEqual(topic.students.toSorted(), ["Анна (a1@example.com)", "анна (a2@example.com)", "Без имени", "Борис", "v@example.com"].toSorted());
});

test("one topic for everything, no topics or no works give no block", () => {
  for (const tag of ["Дроби", "", "  ", undefined]) assert.equal(groups({ "Variant A": variant(tag, tag) }, [work("Анна", [tag, tag], [0, 0])]), null);
  assert.equal(groups(A, []), null);
  assert.equal(groups({}, [work("Анна", two, [0, 0, 0, 0])]), null);
  assert.equal(groups(A, [{ ...work("Анна", two, []), result: null }]), null);
});

test("questions without a topic are named, and a work saved without labels takes today's", () => {
  const mixed = { "Variant A": variant("Дроби", "") };
  const data = groups(mixed, [work("Анна", ["", ""], [0, 1])]);
  assert.deepEqual([brief(data.groups), data.unlabelled], [[["Дроби", 0, ["Анна"]]], true]);
  assert.match(topicText(data, "", dictionaries.ru), /Вопросы без указанной темы здесь не учтены\.$/);
});

test("a label edited or a question removed after the test does not change the topic of the work", () => {
  const edited = { "Variant A": { ...variant("Новая тема", "Углы") } };
  assert.deepEqual(brief(groups(edited, [work("Анна", ["Дроби", "Углы", "Дроби"], [0, 1, 0])]).groups), [["Дроби", 0, ["Анна"]]]);
});

test("a different label for every question still groups the students, and rounding hides nobody", () => {
  const tags = Array.from({ length: 20 }, (_, i) => `Тема ${i + 1}`), variants = { "Variant A": variant(...tags) };
  const good = Array.from({ length: 299 }, (_, i) => work(`Ученик ${i}`, tags, tags.map(() => 1)));
  const data = groups(variants, [...good, work("Анна", tags, tags.map((_, i) => i < 2 ? 0 : 1))]);
  assert.deepEqual(data.groups.map(({ percent, questions, students }) => [percent, questions, students]), [[99, "1", ["Анна"]], [99, "1", ["Анна"]]]);
  assert.equal(data.rest.length, 18);
});

test("the copied text has the title, every group and the topics that need no work, in each language", () => {
  const data = groups(A, [work("Анна", two, [0, 0, 1, 1]), work("Борис", two, [0, 0, 1, 1])]);
  assert.equal(topicText(data, " Дроби и углы ", dictionaries.ru), `Кому какую тему повторить
Тест: Дроби и углы

Дроби
Результат класса: 0%, вопросов у ученика: 2
Меньше половины баллов: 2 из 2
Анна, Борис

Темы, где меньше половины баллов не набрал никто: Углы (100%).`);
  for (const locale of ["kk", "en"]) assert.match(topicText(data, "Т", dictionaries[locale]), /\n\nДроби\n.*0%.*2\n.*2.*2\nАнна, Борис\n\n.*Углы \(100%\)\.$/s);
});
