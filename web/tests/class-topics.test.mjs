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
