import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { classTopics } from "../lib/class-topics.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const student = (n) => ({ email: `s${n}@school.kz`, student_id: `s${n}`, full_name: `Ученик ${n}` });
const members = [student(1), student(2), student(3)];
const answer = (skill_tag, score, extra = {}) => ({ id: "q", skill_tag, score, requires_manual_review: false, ...extra });
const work = (test_id, student_id, per_question, extra = {}) => ({
  test_id, student_id, percentage: 50, submitted_at: "2026-09-01T08:00:00Z", per_question, manually_reviewed_by: null, per_question_scoring: null, ...extra,
});
const times = (count, tag, score, extra) => Array.from({ length: count }, () => answer(tag, score, extra));
/** One work of every student on one test, all with the same answers. */
const everyone = (test_id, per_question, extra) => members.map(({ student_id }) => work(test_id, student_id, per_question, extra));
/** Topics with enough data, whether or not somebody needs them again. */
const judged = ({ topics, fine }) => [...topics, ...fine];
const brief = (topics) => topics.map(({ name, percent, tests, answers, students }) => [name, percent, tests, answers, students]);

test("topics add up over all tests, weakest first, with the students below half of the points", () => {
  const works = [
    ...everyone("t1", [...times(2, "Дроби", 0), ...times(4, "Углы", 1)]),
    work("t2", "s1", times(4, "Дроби", 1)), work("t2", "s2", times(2, "Дроби", 1)), work("t2", "s3", times(2, "Дроби", 0.5)),
  ];
  const data = classTopics(members, works);
  assert.deepEqual(brief(judged(data)), [["Дроби", 50, 2, 14, 3], ["Углы", 100, 1, 12, 3]]);
  assert.deepEqual(judged(data).map((topic) => topic.weak), [["Ученик 3"], []], "exactly half is not less than half");
  assert.deepEqual([data.works, data.few, data.unscored, data.unlabelled, data.fullMarks], [6, [], 0, false, false]);
});

test("topics where nobody is below half are kept apart, weakest first, even when the class result is low", () => {
  const works = [...everyone("t1", [...times(4, "Сильная", 1), ...times(4, "Средняя", 0.54), ...times(4, "Половина", 0.5)]),
    work("t2", "s1", times(4, "Один отстал", 0)), work("t2", "s2", times(4, "Один отстал", 1)), work("t2", "s3", times(4, "Один отстал", 1)), work("t3", "s1", times(2, "Мало", 1))];
  const data = classTopics(members, works);
  assert.deepEqual(data.topics.map(({ name, percent, weak }) => [name, percent, weak]), [["Один отстал", 67, ["Ученик 1"]]], "a higher class result still needs a topic for somebody");
  assert.deepEqual(data.fine.map(({ name, percent }) => [name, percent]), [["Половина", 50], ["Средняя", 54], ["Сильная", 100]]);
  assert.deepEqual(data.few.map(({ name }) => name), ["Мало"], "little data is never called fine");
});

test("labels that differ in case, spaces or final punctuation are one topic, and nothing else is merged", () => {
  const data = classTopics(members, [...everyone("t1", times(4, "Сложение дробей", 1)), ...everyone("t2", times(4, "  сложение   ДРОБЕЙ. ", 0)), ...everyone("t3", times(4, "Сложение дробей (5 класс)", 1)), ...everyone("t4", times(4, "Сложение-дробей", 1))]);
  assert.deepEqual(brief(judged(data)), [["Сложение дробей", 50, 2, 24, 3], ["Сложение дробей (5 класс)", 100, 1, 12, 3], ["Сложение-дробей", 100, 1, 12, 3]]);
});

test("a partly right answer counts by its points, and a task worth nothing adds nothing", () => {
  const data = classTopics(members, everyone("t1", [...times(4, "Дроби", 0.5, { points: 3 }), answer("Дроби", 1, { points: 4 }), answer("Дроби", 0, { points: 0 })]));
  assert.deepEqual(brief(judged(data)), [["Дроби", 63, 1, 15, 3]]);
});

test("topics with little data are kept apart; a class of two needs only its two students", () => {
  const works = [...everyone("t1", times(3, "Девять ответов", 0)), work("t2", "s1", times(20, "Один ученик", 0)), ...everyone("t3", times(4, "Хватает", 0))];
  const data = classTopics(members, works);
  assert.deepEqual(data.topics.map(({ name }) => name), ["Хватает"]);
  assert.deepEqual(data.few.map(({ name }) => name).sort(), ["Девять ответов", "Один ученик"]);
  assert.equal(data.minStudents, 3);
  const pair = classTopics(members.slice(0, 2), works);
  assert.deepEqual([pair.minStudents, pair.topics.map(({ name }) => name)], [2, []]);
  assert.deepEqual(classTopics(members.slice(0, 2), [...everyone("t1", times(5, "Дроби", 0))]).topics.map(({ name }) => name), ["Дроби"]);
});

test("works checked by hand: kept automatic marks count, answers without any mark and dictations do not", () => {
  const byHand = { manually_reviewed_by: "teacher", per_question_scoring: "unscored" };
  const cleared = { auto_score: 1 };
  const data = classTopics(members, everyone("t1", [...times(4, "Дроби", null, cleared), ...times(2, "Сочинение", null), answer("Диктант", 0.4, { dictation: {} })], byHand));
  assert.deepEqual(brief(judged(data)), [["Дроби", 100, 1, 12, 3]]);
  assert.deepEqual([data.few, data.unscored, data.fullMarks], [[], 9, false]);
  const full = classTopics(members, everyone("t1", times(4, "Дроби", null, { auto_score: 0 }), { ...byHand, percentage: 100 }));
  assert.deepEqual([full.fine[0].percent, full.fullMarks], [100, true], "a full total from the teacher clears the topic");
});

test("an answer waiting for the teacher is not a zero", () => {
  const data = classTopics(members, everyone("t1", [...times(4, "Дроби", 1), answer("Дроби", 0, { requires_manual_review: true })], { percentage: null }));
  assert.deepEqual([brief(judged(data)), data.unscored], [[["Дроби", 100, 1, 12, 3]], 3]);
});

test("the latest work on a test counts, and only students of the class do", () => {
  const first = everyone("t1", times(4, "Дроби", 0)), second = everyone("t1", times(4, "Дроби", 1));
  const data = classTopics([...members, { email: "new@school.kz", student_id: null }], [...first, ...second, work("t1", "removed", times(4, "Дроби", 0))]);
  assert.deepEqual([brief(judged(data)), data.works], [[["Дроби", 100, 1, 12, 3]], 3]);
});

test("students are named as in the class progress; namesakes are told apart by email", () => {
  const twins = [{ ...student(1), full_name: "Ким Анна" }, { ...student(2), full_name: "Ким Анна" }, { ...student(3), full_name: null }, { ...student(4), full_name: null }];
  const works = twins.map(({ student_id }) => work("t1", student_id, times(4, "Дроби", 0)));
  assert.deepEqual(classTopics(twins, works, new Map([["s3", "Әлия"]])).topics[0].weak.sort(), ["s4@school.kz", "Ким Анна (s1@school.kz)", "Ким Анна (s2@school.kz)", "Әлия"]);
});

test("no works, no labels and broken results give nothing to show", () => {
  assert.deepEqual(classTopics(members, []), { works: 0, topics: [], fine: [], few: [], minStudents: 3, unscored: 0, unlabelled: false, fullMarks: false });
  const data = classTopics(members, [work("t1", "s1", [answer("", 1), answer(" . ", 1), answer(undefined, 1)]), work("t1", "s2", null), work("t1", "s3", [null])]);
  assert.deepEqual([data.works, judged(data), data.few, data.unlabelled], [3, [], [], true]);
});

// Change over time. Dates in works run oldest first, as the route sends them.
const day = (date) => ({ submitted_at: `${date}T08:00:00Z` });
const crowd = (count) => Array.from({ length: count }, (_, i) => student(i + 1));
/** Works of students from..to on one test, each with `right` right answers out of `of`. */
const sat = (test_id, date, [from, to], right, of, extra) => Array.from({ length: to - from + 1 }, (_, i) =>
  work(test_id, `s${from + i}`, [...times(right, "Дроби", 1), ...times(of - right, "Дроби", 0)], { ...day(date), ...extra }));
const changeOf = (count, works) => judged(classTopics(crowd(count), works)).find(({ name }) => name === "Дроби")?.change;
const short = (change) => change && [change.kind, change.before, change.after, change.from.slice(0, 10), change.to.slice(0, 10)];

test("a topic in two tests gets its first and latest result; the combined figures stay as they were", () => {
  const works = [...sat("t1", "2026-09-10", [1, 20], 1, 4), ...sat("t2", "2026-10-10", [1, 20], 3, 4)];
  const data = classTopics(crowd(20), works);
  assert.deepEqual(brief(judged(data)), [["Дроби", 50, 2, 160, 20]]);
  assert.deepEqual(short(data.fine[0].change), ["better", 25, 75, "2026-09-10", "2026-10-10"], "a topic off the weak list keeps its success");
  assert.equal(short(changeOf(20, [...sat("t1", "2026-09-10", [1, 20], 3, 4), ...sat("t2", "2026-10-10", [1, 20], 1, 4)]))[0], "worse");
  assert.equal(changeOf(20, sat("t1", "2026-09-10", [1, 20], 1, 4)), undefined, "one test has nothing to compare");
});

test("with three tests the first and the latest are compared, by when the class wrote them", () => {
  const works = [...sat("z", "2026-09-10", [1, 20], 1, 4), ...sat("m", "2026-10-10", [1, 20], 4, 4), ...sat("a", "2026-11-10", [1, 20], 3, 4)];
  assert.deepEqual(short(changeOf(20, works)), ["better", 25, 75, "2026-09-10", "2026-11-10"]);
});

test("a small difference is about the same, and a bigger one needs enough answers to be called a change", () => {
  const pair = (count, before, after, of) => short(changeOf(count, [...sat("t1", "2026-09-10", [1, count], before, of), ...sat("t2", "2026-10-10", [1, count], after, of)]));
  assert.deepEqual(pair(20, 10, 13, 20).slice(0, 3), ["same", 50, 65]);
  assert.deepEqual(pair(20, 13, 10, 20).slice(0, 3), ["same", 65, 50]);
  assert.equal(pair(20, 10, 14, 20)[0], "better", "20 points with 400 answers");
  assert.equal(pair(5, 1, 2, 4)[0], "unsure", "25 points with 20 answers on each side may be chance");
  assert.equal(pair(5, 0, 2, 4)[0], "better", "50 points with 20 answers");
});

test("only the same students are compared", () => {
  // Eight strong students wrote the first test only; the other twelve did not change at all.
  const works = [...sat("t1", "2026-09-10", [1, 12], 2, 4), ...sat("t1", "2026-09-10", [13, 20], 4, 4), ...sat("t2", "2026-10-10", [1, 12], 2, 4)];
  assert.deepEqual(short(changeOf(20, works)).slice(0, 3), ["same", 50, 50]);
  assert.equal(changeOf(20, [...sat("t1", "2026-09-10", [1, 10], 0, 4), ...sat("t2", "2026-10-10", [11, 20], 4, 4)]), undefined, "two halves of a class");
});

test("too few students or answers on either side show nothing", () => {
  const first = sat("t1", "2026-09-10", [1, 25], 0, 8), last = sat("t2", "2026-10-10", [1, 25], 8, 8);
  assert.equal(changeOf(25, [...first, ...last.slice(0, 2)]), undefined);
  assert.equal(changeOf(25, [...first, ...last.slice(0, 12)]), undefined, "fewer than half of the class do not speak for it");
  assert.equal(changeOf(25, [...first.slice(0, 2), ...last]), undefined);
  assert.equal(short(changeOf(25, [...first, ...last.slice(0, 13)]))[0], "better");
  assert.equal(changeOf(9, [...sat("t1", "2026-09-10", [1, 9], 0, 1), ...sat("t2", "2026-10-10", [1, 9], 1, 1)]), undefined, "nine answers");
  // A third test only two students have handed in so far does not replace the second one.
  assert.deepEqual(short(changeOf(25, [...first, ...last, ...sat("t3", "2026-11-10", [1, 2], 0, 8)])).slice(1), [0, 100, "2026-09-10", "2026-10-10"]);
});

test("answers without a score are no zeros in the comparison, and a test without scores is not the latest", () => {
  const first = sat("t1", "2026-09-10", [1, 20], 1, 4), second = sat("t2", "2026-10-10", [1, 20], 3, 4);
  const waiting = crowd(20).map(({ student_id }) => work("t3", student_id, times(4, "Дроби", 0, { requires_manual_review: true }), { ...day("2026-11-10"), percentage: null }));
  assert.deepEqual(short(changeOf(20, [...first, ...second, ...waiting])), ["better", 25, 75, "2026-09-10", "2026-10-10"]);
});

test("a work with unscored answers on the topic is left out of the comparison only", () => {
  const open = (count) => times(count, "Дроби", 0, { requires_manual_review: true });
  const first = sat("t1", "2026-09-10", [1, 20], 4, 8);
  const partly = sat("t2", "2026-10-10", [1, 20], 2, 2).map((item) => ({ ...item, percentage: null, per_question: [...item.per_question, ...open(6)] }));
  const data = classTopics(crowd(20), [...first, ...partly]);
  assert.deepEqual([brief(judged(data)), data.unscored], [[["Дроби", 60, 2, 200, 20]], 120], "the combined figures still have the scored answers");
  assert.equal(judged(data)[0].change, undefined, "two right answers out of eight are not 100%");
  // The order of the answers does not matter, and a first test with unscored answers is no better a base.
  const before = first.map((item) => ({ ...item, per_question: [...open(1), ...item.per_question] }));
  assert.equal(changeOf(20, [...before, ...sat("t2", "2026-10-10", [1, 20], 8, 8)]), undefined);
  // Unscored answers on another topic do not matter.
  const other = sat("t2", "2026-10-10", [1, 20], 8, 8).map((item) => ({ ...item, per_question: [...item.per_question, answer("Сочинение", 0, { requires_manual_review: true })] }));
  assert.deepEqual(short(changeOf(20, [...first, ...other])).slice(0, 3), ["better", 50, 100]);
});

test("the latest attempt counts and dates the work: a test the class wrote again moves to its new date", () => {
  const first = sat("t1", "2026-09-10", [1, 20], 0, 4), other = sat("t2", "2026-10-10", [1, 20], 2, 4), again = sat("t1", "2026-11-10", [1, 20], 4, 4);
  assert.deepEqual(short(changeOf(20, [...first, ...other, ...again])), ["better", 50, 100, "2026-10-10", "2026-11-10"]);
  // One student wrote the first test late: it keeps its date, and this student, who did them in the other order, is left out.
  const late = [...first.slice(1), ...sat("t2", "2026-10-10", [1, 20], 4, 4), ...sat("t1", "2026-12-10", [1, 1], 4, 4)];
  assert.deepEqual(short(changeOf(20, late)), ["better", 0, 100, "2026-09-10", "2026-10-10"]);
  assert.equal(changeOf(20, [...first, ...sat("t1", "2026-11-10", [1, 20], 4, 4)]), undefined, "one test written twice is still one test");
});

test("a test with many unscored answers is not compared, as its complete works are mostly the right ones", () => {
  const first = sat("t1", "2026-09-10", [1, 20], 2, 4);
  // One short answer and three choices. Exact short answers are scored at once; the other eight wait, and turn out wrong.
  const exact = sat("t2", "2026-10-10", [1, 12], 3, 4);
  const others = (short) => crowd(20).slice(12).map(({ student_id }) => work("t2", student_id, [short, answer("Дроби", 1), ...times(2, "Дроби", 0)], day("2026-10-10")));
  const waiting = answer("Дроби", 0, { requires_manual_review: true });
  assert.equal(changeOf(20, [...first, ...exact, ...others(waiting)]), undefined);
  assert.deepEqual(short(changeOf(20, [...first, ...exact, ...others(answer("Дроби", 0))])).slice(0, 3), ["same", 50, 55]);
  // A total from the teacher gives the short answer no score of its own, so the test stays out.
  const totals = others(answer("Дроби", null)).map((item) => ({ ...item, percentage: 30, manually_reviewed_by: "teacher", per_question_scoring: "unscored" }));
  assert.equal(changeOf(20, [...first, ...exact, ...totals]), undefined);
  // The same holds for the earlier test.
  const late = [...exact, ...others(waiting)].map((item) => ({ ...item, test_id: "t0", ...day("2026-08-10") }));
  assert.equal(changeOf(20, [...late, ...first]), undefined);
});

test("blank essays scored at once do not speak for those still waiting", () => {
  const first = sat("t1", "2026-09-10", [1, 20], 1, 2);
  const blank = sat("t2", "2026-10-10", [1, 11], 0, 2);
  const waiting = crowd(20).slice(11).map(({ student_id }) => work("t2", student_id, times(2, "Дроби", null, { requires_manual_review: true }), day("2026-10-10")));
  assert.equal(changeOf(20, [...first, ...blank, ...waiting]), undefined);
});

test("up to one work in ten may have unscored answers, and a third test with many of them leaves the other two", () => {
  const first = sat("t1", "2026-09-10", [1, 20], 1, 4);
  const withWaiting = (count, test_id, date) => sat(test_id, date, [1, 20], 3, 4).map((item, i) => i < count ? { ...item, per_question: [...item.per_question, answer("Дроби", 0, { requires_manual_review: true })] } : item);
  const second = (count) => short(changeOf(20, [...first, ...withWaiting(count, "t2", "2026-10-10")]));
  assert.deepEqual(second(1).slice(0, 3), ["better", 25, 75]);
  assert.deepEqual(second(2).slice(0, 3), ["better", 25, 75], "exactly one in ten");
  assert.equal(second(3), undefined);
  assert.deepEqual(short(changeOf(20, [...first, ...sat("t2", "2026-10-10", [1, 20], 3, 4), ...withWaiting(8, "t3", "2026-11-10")])), ["better", 25, 75, "2026-09-10", "2026-10-10"]);
});

test("days are those of Kazakhstan, as on the page", () => {
  const pair = (from, to) => short(changeOf(20, [...sat("t1", "", [1, 20], 0, 4, { submitted_at: from }), ...sat("t2", "", [1, 20], 4, 4, { submitted_at: to })]));
  assert.equal(pair("2026-09-12T19:30:00Z", "2026-09-13T05:00:00Z"), undefined, "both on 13 September");
  assert.equal(pair("2026-09-12T18:30:00Z", "2026-09-12T19:30:00Z")[0], "better", "12 and 13 September, though one day in UTC");
});

test("two tests on one day are not a change over time", () => {
  assert.equal(changeOf(20, [...sat("t1", "2026-09-10", [1, 20], 0, 4), ...sat("t2", "2026-09-10", [1, 20], 4, 4, { submitted_at: "2026-09-10T09:00:00Z" })]), undefined);
});

test("points weigh the comparison as they weigh the topic", () => {
  const heavy = (test_id, date, score) => crowd(10).map(({ student_id }) => work(test_id, student_id, [answer("Дроби", score, { points: 3 }), ...times(3, "Дроби", 0)], day(date)));
  assert.deepEqual(short(changeOf(10, [...heavy("t1", "2026-09-10", 0), ...heavy("t2", "2026-10-10", 1)])).slice(0, 3), ["better", 0, 50]);
});

test("the number of students needed agrees with its noun", () => {
  const { ru, en } = dictionaries;
  assert.match(ru.classes.topics.fewLead(10, 1), /не меньше 1 ученика\./);
  assert.match(ru.classes.topics.fewLead(10, 3), /не меньше 3 учеников\./);
  assert.match(en.classes.topics.fewLead(10, 1), /at least 1 student\./);
});

// The route against a fake database that, like PostgREST, never returns more than 1,000 rows.
const mocks = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.topicMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = () => globalThis.topicMocks.db;"],
  ["@/lib/student-lookup", "export const profileNames = async () => new Map();"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (mocks.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(mocks.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET } = await import("../app/api/classes/[id]/progress/route.ts");

function setup({ classRow = { id: "c1" }, attempts = [], failing = false, role = "teacher" } = {}) {
  const queries = [];
  const db = { from(table) {
    const calls = {};
    queries.push({ table, calls });
    const finish = () => {
      if (table === "web_classes") return { data: classRow, error: null };
      if (table === "web_class_members") return { data: members, error: null };
      if (table === "web_tests") return { data: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, title: `Тест ${i}` })), error: null };
      if (failing) return { data: null, error: { message: "down" } };
      const after = calls.or ? attempts.findIndex((row) => calls.or[0].endsWith(`id.gt.${row.id})`)) + 1 : 0;
      return { data: attempts.slice(after, after + Math.min(calls.limit[0], 1000)), error: null };
    };
    const query = { then: (resolve, reject) => Promise.resolve(finish()).then(resolve, reject), maybeSingle: async () => finish() };
    for (const name of ["select", "eq", "in", "order", "limit", "or"]) query[name] = (...args) => { if (name === "eq" || name === "in") (calls[name] ??= []).push(args); else calls[name] = args; return query; };
    return query;
  } };
  globalThis.topicMocks = { actor: { id: "teacher-1", role, accessToken: "token" }, db };
  return queries;
}
const get = (search = "?topics=1") => GET({ nextUrl: new URL(`https://x.kz/api${search}`) }, { params: Promise.resolve({ id: "c1" }) });

test("the route reads every page and sends only the summary", async () => {
  // 1,203 works, more than one request returns; only the last page has the second topic.
  const attempts = Array.from({ length: 1203 }, (_, i) => ({ id: `a${i}`, ...work(`t${i % 50}-${i}`, `s${i % 3 + 1}`, [answer(i < 1191 ? "Дроби" : "Углы", i < 1191 ? 1 : 0, { dictation: undefined, secret: "сырые данные" })]) }));
  const queries = setup({ attempts });
  const response = await get();
  assert.equal(response.status, 200);
  const text = await response.text(), data = JSON.parse(text);
  assert.deepEqual([data.works, data.truncated, brief(judged(data))], [1203, false, [["Углы", 0, 12, 12, 3], ["Дроби", 100, 1191, 1191, 3]]]);
  assert.doesNotMatch(text, /сырые|per_question|student_id|@school/);
  const reads = queries.filter(({ table }) => table === "web_attempts");
  assert.equal(reads.length, 3);
  for (const { calls } of reads) {
    assert.deepEqual(calls.in.map(([column]) => column), ["test_id", "student_id"]);
    assert.deepEqual(calls.in[1][1], ["s1", "s2", "s3"]);
    assert.doesNotMatch(calls.select[0], /answers|(^|,)result(,|$)/);
  }
});

test("class progress itself does not load the results", async () => {
  const queries = setup({ attempts: [{ id: "a1", ...work("t1", "s1", []) }] });
  const data = await (await get("")).json();
  assert.deepEqual([data.columns.length, data.rows.length, data.topics], [1, 3, undefined]);
  assert.equal(queries.find(({ table }) => table === "web_attempts").calls.select[0], "id,test_id,student_id,percentage,submitted_at");
});

test("a class of another teacher, a student and a failed read get no topics", async () => {
  let queries = setup({ classRow: null });
  assert.equal((await get()).status, 404);
  assert.deepEqual(queries.map(({ table }) => table), ["web_classes"]);
  assert.deepEqual(queries[0].calls.eq, [["id", "c1"], ["owner_id", "teacher-1"]]);
  queries = setup({ role: "student" });
  assert.equal((await get()).status, 401);
  assert.equal(queries.length, 0);
  setup({ failing: true });
  assert.equal((await get()).status, 503);
});
