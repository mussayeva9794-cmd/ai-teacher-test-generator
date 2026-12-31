import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { liveCount, nextPoll } from "../lib/live-count.ts";

const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.countMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = token => globalThis.countMocks.db(token);"],
  ["@/lib/supabase-admin", "export const adminClient = () => { throw new Error('the count needs no service key'); };"],
  ["@/lib/student-lookup", "export const studentProfiles = () => { throw new Error('the count needs no names'); };"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET } = await import("../app/api/tests/[id]/attempts/route.ts");
const { dictionaries } = await import("../lib/i18n/dictionaries/index.ts");

const members = (...ids) => ids.map((student_id, i) => ({ id: `m${i}`, email: `m${i}@school.kz`, student_id, created_at: "" }));

test("students are counted once, against the present class list", () => {
  assert.deepEqual(liveCount(["s1", "s1", "s2"], members("s1", "s2", "s3", null)), { submitted: 2, total: 4 });
  assert.deepEqual(liveCount([], members("s1")), { submitted: 0, total: 1 });
  // Removed from the class after submitting: never 2 of 1.
  assert.deepEqual(liveCount(["s1", "gone"], members("s1")), { submitted: 1, total: 1 });
  // Added during the lesson: the class is no longer finished.
  assert.deepEqual(liveCount(["s1"], members("s1", null)), { submitted: 1, total: 2 });
});

test("without a class the email list gives the total, and nothing does when it cannot be right", () => {
  assert.deepEqual(liveCount(["s1"], undefined, ["a@x.kz", "b@x.kz", "a@x.kz"]), { submitted: 1, total: 2 });
  assert.deepEqual(liveCount(["s1", "s2"], undefined, ["a@x.kz"]), { submitted: 2, total: null });
  assert.deepEqual(liveCount(["s1", "s1"], undefined), { submitted: 1, total: null });
  assert.deepEqual(liveCount(["s1"], []), { submitted: 1, total: null });
});

test("the wait grows with failures in a row up to a minute", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(nextPoll), [12_000, 12_000, 24_000, 48_000, 60_000, 60_000]);
});

test("the count reads naturally in the three languages, with and without a total", () => {
  // The two numbers never part at the end of a line: "Тапсырғандар: 25" alone would name the class size.
  const say = (locale, ...args) => dictionaries[locale].testPage.qrSubmitted(...args);
  assert.deepEqual(["ru", "kk", "en"].map(locale => say(locale, 17, 25)), ["Сдали: 17\u00a0из\u00a025", "Тапсырғандар: 25\u00a0оқушыдан\u00a017", "Submitted: 17\u00a0of\u00a025"]);
  assert.deepEqual(["ru", "kk", "en"].map(locale => say(locale, 0, null)), ["Сдали: 0", "Тапсырғандар: 0", "Submitted: 0"]);
});

/** Works of one test in a fake database that filters as PostgREST would. */
function countDb(works, { owner = "t1", error = null } = {}) {
  const queries = [];
  const db = token => ({ from: table => {
    const filters = {}, query = { table, token, filters };
    queries.push(query);
    const rows = () => works.filter(row => row.test_id === filters.test_id && row.link_id === filters.link_id && (!filters.after || row.id > filters.after));
    const q = {
      select: columns => { query.columns = columns; return q; },
      eq: (column, value) => { filters[column] = value; return q; },
      gt: (_column, value) => { filters.after = value; return q; },
      order: () => q,
      limit: async count => error ? { data: null, error } : { data: rows().sort((a, b) => a.id < b.id ? -1 : 1).slice(0, count), error: null },
      maybeSingle: async () => ({ data: filters.owner_id === owner ? { id: filters.id, variants: {} } : null }),
    };
    return q;
  } });
  return { db, queries };
}
const ask = async (db, actor = { id: "t1", role: "teacher", accessToken: "teacher-token" }) => {
  globalThis.countMocks = { actor, db };
  return GET({ nextUrl: new URL("https://x.test/api/tests/T/attempts?link=l1") }, { params: Promise.resolve({ id: "T" }) });
};
const work = (n, link_id = "l1", test_id = "T") => ({ id: String(n).padStart(6, "0"), test_id, link_id, student_id: `s${n}` });

test("the route tells who submitted by one link, however many works other links have, and nothing else", async () => {
  const works = [...Array.from({ length: 2300 }, (_, n) => work(n)), { ...work(2300), student_id: "s1" }, ...Array.from({ length: 200 }, (_, n) => work(5000 + n, "l2")), work(9000, "l1", "other")];
  const { db, queries } = countDb(works);
  const response = await ask(db);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ["students"]);
  assert.equal(body.students.length, 2300);
  const reads = queries.filter(query => query.table === "web_attempts");
  assert.equal(reads.length, 3);
  for (const read of reads) assert.deepEqual([read.columns, read.token, read.filters.test_id, read.filters.link_id], ["id,student_id", "teacher-token", "T", "l1"]);
});

test("the count keeps the checks of the results: teacher, own test, no partial answer", async () => {
  const { db, queries } = countDb([work(1)], { owner: "another-teacher" });
  assert.equal((await ask(db)).status, 404);
  assert.equal((await ask(db, null)).status, 401);
  assert.equal((await ask(db, { id: "t1", role: "student", accessToken: "x" })).status, 401);
  assert.ok(queries.every(query => query.table === "web_tests"));
  assert.equal((await ask(countDb([], { error: { code: "57014" } }).db)).status, 503);
});
