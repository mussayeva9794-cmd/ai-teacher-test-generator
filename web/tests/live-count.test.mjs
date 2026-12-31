import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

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
const { liveCount, nextPoll } = await import("../lib/live-count.ts");
const { emailOf, notSubmitted } = await import("../lib/not-submitted.ts");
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

test("the class count agrees with the list of who has not submitted, also for a student not tied to the class yet", () => {
  const list = members("s1", null, null);
  const attempt = (student_id, more) => ({ id: student_id, link_id: "open", student_id, student_name: "Имя", ...more });
  // As the API sends them: with an email, and with the email standing in for a missing name.
  const attempts = [attempt("s1", { student_email: "other@mail.kz" }), attempt("s2", { student_email: "M1@School.kz" }), attempt("s3", { student_name: "m2@school.kz", student_email: null })];
  const accounts = attempts.map((row) => ({ student_id: row.student_id, email: emailOf(row) }));
  for (const some of [[], attempts.slice(0, 1), attempts.slice(0, 2), attempts]) {
    const { submitted, total } = liveCount(some.map((row) => row.student_id), list, accounts);
    const [row] = notSubmitted([{ id: "l1", class_id: "7A", is_active: true }], [{ id: "7A", name: "7A", is_active: true, web_class_members: list }], some).classes;
    assert.deepEqual([submitted, total], [row.total - row.missing.length, row.total]);
  }
  // An account whose attempt was reset is known by email but has not submitted.
  assert.deepEqual(liveCount(["s1"], list, accounts), { submitted: 1, total: 3 });
});

test("without a class the email list gives the total, and nothing does when it cannot be right", () => {
  assert.deepEqual(liveCount(["s1"], undefined, [], ["a@x.kz", "b@x.kz", "a@x.kz"]), { submitted: 1, total: 2 });
  assert.deepEqual(liveCount(["s1", "s2"], undefined, [], ["a@x.kz"]), { submitted: 2, total: null });
  assert.deepEqual(liveCount(["s1", "s1"], undefined), { submitted: 1, total: null });
  assert.deepEqual(liveCount(["s1"], []), { submitted: 0, total: null });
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

const L1 = "11111111-1111-4111-8111-111111111111", L2 = "22222222-2222-4222-8222-222222222222";
/** Works in a fake database that filters as PostgREST would. */
function countDb(works, { owner = "t1", error = null } = {}) {
  const queries = [];
  const db = token => ({ from: table => {
    const filters = {}, query = { table, token, filters };
    queries.push(query);
    const rows = () => works.filter(row => row.test_id === filters.test_id && (!("link_id" in filters) || row.link_id === filters.link_id) && (!filters.after || row.id > filters.after));
    const q = {
      select: columns => { query.columns = columns; return q; },
      eq: (column, value) => { filters[column] = value; return q; },
      gt: (_column, value) => { filters.after = value; return q; },
      order: () => q,
      limit: async count => error ? { data: null, error } : { data: rows().sort((a, b) => a.id < b.id ? -1 : 1).slice(0, count), error: null },
      maybeSingle: async () => ({ data: filters.owner_id === owner ? { id: filters.id } : null }),
    };
    return q;
  } });
  return { db, queries };
}
const ask = async (db, query, actor = { id: "t1", role: "teacher", accessToken: "teacher-token" }) => {
  globalThis.countMocks = { actor, db };
  return GET({ nextUrl: new URL(`https://x.test/api/tests/T/attempts?${query}`) }, { params: Promise.resolve({ id: "T" }) });
};
const work = (n, link_id = L1, test_id = "T") => ({ id: String(n).padStart(6, "0"), test_id, link_id, student_id: `s${n}` });
const everyone = "submitters=true", byLink = `submitters=true&link=${L1}`;

test("the route tells who submitted the test, or by one link, in full and nothing else", async () => {
  const works = [...Array.from({ length: 2300 }, (_, n) => work(n)), { ...work(2300), student_id: "s1" }, ...Array.from({ length: 200 }, (_, n) => work(5000 + n, L2)), work(9000, L1, "other")];
  for (const [query, count] of [[byLink, 2300], [everyone, 2500]]) {
    const { db, queries } = countDb(works);
    const response = await ask(db, query);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(Object.keys(body), ["students"]);
    assert.equal(body.students.length, count);
    const [own, ...reads] = queries;
    // The same check of the owner as for the results, without downloading the questions.
    assert.deepEqual([own.table, own.columns, own.filters], ["web_tests", "id", { id: "T", owner_id: "t1" }]);
    assert.equal(reads.length, 3);
    for (const read of reads) assert.deepEqual([read.table, read.columns, read.token, read.filters.test_id, read.filters.link_id], ["web_attempts", "id,student_id", "teacher-token", "T", query === byLink ? L1 : undefined]);
  }
});

test("the count keeps the checks of the results: teacher, own test, no partial answer", async () => {
  for (const query of [everyone, byLink]) {
    const { db, queries } = countDb([work(1)], { owner: "another-teacher" });
    assert.equal((await ask(db, query)).status, 404);
    assert.equal((await ask(db, query, null)).status, 401);
    assert.equal((await ask(db, query, { id: "t1", role: "student", accessToken: "x" })).status, 401);
    assert.ok(queries.every(row => row.table === "web_tests"));
    assert.equal((await ask(countDb([], { error: { code: "57014" } }).db, query)).status, 503);
  }
});

test("a link id that is empty or not an id is refused before the database is asked", async () => {
  for (const link of ["", "l1", `${L1}x`, "null", `${L1},${L2}`]) {
    const { db, queries } = countDb([work(1)]);
    assert.equal((await ask(db, `submitters=true&link=${link}`)).status, 400, link);
    assert.equal(queries.length, 0);
    assert.equal((await ask(db, `submitters=true&link=${link}`, null)).status, 401);
  }
});
