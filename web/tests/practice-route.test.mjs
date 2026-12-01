import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { studentProblems } from "../lib/problem-instances.ts";

// /api/practice against a fake admin database.
const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.practiceMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase-admin", "export const adminClient = () => globalThis.practiceMocks.db;"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET, POST } = await import("../app/api/practice/route.ts");

function fakeDb(tables) {
  return { from(table) {
    const calls = [];
    const finish = () => {
      let rows = tables[table] || [];
      for (const [name, column, value] of calls) {
        if (name === "eq") rows = rows.filter((row) => row[column] === value);
        if (name === "in") rows = rows.filter((row) => value.includes(row[column]));
      }
      return { data: rows, error: null };
    };
    const query = { then: (resolve, reject) => Promise.resolve(finish()).then(resolve, reject) };
    for (const name of ["select", "eq", "in", "order", "limit"]) query[name] = (...args) => { calls.push([name, ...args]); return query; };
    return query;
  } };
}

const problem = {
  id: "p1", type: "problem", question: "A body moves {v} m/s for {t} s. Find the distance.", correct_answer: "", explanation: "s = v * t = {v} * {t}", skill_tag: "motion",
  variables: [{ name: "v", min: 5, max: 20, step: 1 }, { name: "t", min: 2, max: 10, step: 2 }], formula: "v*t", unit: "m", tolerance: 1,
};
const choice = { id: "m1", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4", explanation: "", skill_tag: "" };
const variant = { title: "Physics", instructions: "", questions: [problem, choice] };
const tables = {
  web_attempts: [
    { test_id: "t1", link_id: "l1", variant_name: "Variant A", student_id: "s1", submitted_at: "2026-10-01T10:00:00Z" },
    { test_id: "t2", link_id: "l2", variant_name: "Variant A", student_id: "other", submitted_at: "2026-10-01T10:00:00Z" },
  ],
  web_tests: [
    { id: "t1", title: "Motion", topic: "Physics", variants: { "Variant A": variant } },
    { id: "t2", title: "Secret test", topic: null, variants: { "Variant A": variant } },
  ],
  web_share_links: [{ id: "l1", variant_snapshot: null }, { id: "l2", variant_snapshot: null }],
};
const student = { id: "s1", role: "student" };
const call = async (method, body, actor = student) => {
  globalThis.practiceMocks = { actor, db: fakeDb(tables) };
  const response = method === "GET" ? await GET({}) : await POST({ json: async () => body });
  return { status: response.status, body: await response.json() };
};
const ask = (action, seed, extra = {}) => call("POST", { test_id: "t1", question_id: "p1", seed, action, ...extra });
const numbers = (text) => text.match(/\d+/g).map(Number);

test("only problems of tests this student handed in are listed", async () => {
  const { status, body } = await call("GET");
  assert.equal(status, 200);
  assert.deepEqual(body.problems, [{ test_id: "t1", question_id: "p1", title: "Motion", topic: "Physics" }]);
});

test("a practice problem has its own numbers and gives away neither formula nor answer", async () => {
  const { body } = await ask("new", 7);
  assert.equal(body.question.question.includes("{"), false);
  const json = JSON.stringify(body);
  for (const secret of ["formula", "variables", "correct_answer", "explanation", "v*t"]) assert.equal(json.includes(secret), false, secret);
  assert.equal(body.question.unit, "m");
  assert.deepEqual((await ask("new", 7)).body, body, "the same seed gives the same numbers");
  const texts = new Set();
  for (let seed = 0; seed < 30; seed += 1) texts.add((await ask("new", seed)).body.question.question);
  assert.ok(texts.size > 10, "new numbers each time");
});

test("checking grades the answer for that seed only and shows the right answer", async () => {
  const [v, t] = numbers((await ask("new", 11)).body.question.question);
  const right = await ask("check", 11, { answer: String(v * t) });
  assert.equal(right.body.correct, true);
  assert.equal(right.body.right, `${v * t} m`);
  const wrong = await ask("check", 11, { answer: String(v * t + 7) });
  assert.equal(wrong.body.correct, false);
  assert.equal(wrong.body.right, `${v * t} m`);
  // The numbers of a different seed give a different right answer.
  const [v2, t2] = numbers((await ask("new", 12)).body.question.question);
  assert.equal((await ask("check", 12, { answer: String(v2 * t2) })).body.correct, true);
});

test("the hint is the worked solution with this seed's numbers", async () => {
  const [v, t] = numbers((await ask("new", 5)).body.question.question);
  assert.equal((await ask("hint", 5)).body.hint, `s = v * t = ${v} * ${t}`);
});

test("another student's test, a question that is not a problem and bad input are refused", async () => {
  assert.equal((await call("POST", { test_id: "t2", question_id: "p1", seed: 1, action: "new" })).status, 404);
  assert.equal((await call("POST", { test_id: "t1", question_id: "m1", seed: 1, action: "new" })).status, 404);
  assert.equal((await call("POST", { test_id: "t1", question_id: "zz", seed: 1, action: "new" })).status, 404);
  assert.equal((await ask("new", 1.5)).status, 400);
  assert.equal((await ask("new", -1)).status, 400);
  assert.equal((await ask("solve", 1)).status, 400);
  assert.equal((await ask("check", 1)).status, 400, "a check needs an answer");
});

test("teachers and signed-out visitors cannot use practice", async () => {
  assert.equal((await call("GET", undefined, { id: "t", role: "teacher" })).status, 403);
  assert.equal((await call("POST", { test_id: "t1", question_id: "p1", seed: 1, action: "new" }, { id: "t", role: "teacher" })).status, 403);
  assert.equal((await call("GET", undefined, null)).status, 401);
});

test("the teacher sees the numbers each student got, the same as the test page", () => {
  const mine = studentProblems(variant, "tok", "s1", true);
  const other = studentProblems(variant, "tok", "s2", true);
  assert.ok(mine.p1.question && !mine.p1.question.includes("{"));
  const [v, t] = numbers(mine.p1.question);
  assert.equal(mine.p1.answer, `${v * t} m`);
  assert.deepEqual(studentProblems(variant, "tok", "s1", true), mine);
  assert.notEqual(other.p1.question, mine.p1.question);
  assert.equal(studentProblems({ ...variant, questions: [choice] }, "tok", "s1", true), undefined);
  // Without randomizing everyone has the same numbers.
  assert.deepEqual(studentProblems(variant, "tok", "s1", false), studentProblems(variant, "tok", "s2", false));
});
