import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.openMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = token => globalThis.openMocks.db(token);"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET } = await import("../app/api/links/open/route.ts");
const { countLink, daysUntil, isStale, MAX_OPEN_LINKS, openNow } = await import("../lib/open-links.ts");
const { classReminder } = await import("../lib/reminder.ts");
const { dictionaries } = await import("../lib/i18n/dictionaries/index.ts");

const NOW = Date.now(), DAY = 86_400_000;
const at = days => new Date(NOW + days * DAY).toISOString();
const link = (id, { deadline = null, emails = [], ...more } = {}) => ({
  id, token: `token-${id}`, test_id: "t1", class_id: null, variant_name: "Variant A", is_active: true, created_at: at(-1),
  settings: { deadline_at: deadline, allowed_students: emails }, web_tests: { title: "Дроби", language: "russian" }, ...more,
});
const member = (id, student_id = id) => ({ id, email: `${id}@school.kz`, student_id, created_at: "" });
const group = (id, members, is_active = true) => ({ id, name: id.toUpperCase(), is_active, created_at: "", web_class_members: members });
const mark = (n, student_id, link_id = "a", test_id = "t1") => ({ id: String(n).padStart(6, "0"), test_id, link_id, student_id });
const ids = links => links.map(row => row.id);

test("only links that let students in are listed: the soonest deadline first, then undated ones, the newest first", () => {
  const links = [
    link("undated-old", { created_at: at(-40) }), link("undated-new", { created_at: at(-2) }), link("next-week", { deadline: at(7) }), link("soon", { deadline: at(0.1) }),
    link("past", { deadline: at(-0.1) }), link("broken", { deadline: "not a date" }), link("closed", { is_active: false }),
    link("archived-class", { class_id: "7b" }), link("class", { class_id: "7a", deadline: at(1) }), link("unknown-class", { class_id: "x" }),
  ];
  assert.deepEqual(ids(openNow(links, [group("7a", []), group("7b", [], false)], NOW)), ["soon", "class", "next-week", "undated-new", "undated-old"]);
});

test("a class that got the same variant again with the same deadline is listed once, by the newer link; with another deadline both stay", () => {
  const classes = [group("7a", []), group("7b", [])];
  const shown = (older, newer) => ids(openNow([link("old", { class_id: "7a", created_at: at(-3), ...older }), link("new", { class_id: "7a", ...newer })], classes, NOW));
  assert.deepEqual(shown({}, {}), ["new"]);
  assert.deepEqual(shown({ deadline: at(1) }, { deadline: at(1) }), ["new"]);
  // The class must finish today, and an absent student got a link without a deadline, or with a later one.
  assert.deepEqual(shown({ deadline: at(0.1) }, {}), ["old", "new"]);
  assert.deepEqual(shown({ deadline: at(0.1) }, { deadline: at(3) }), ["old", "new"]);
  assert.deepEqual(shown({}, { deadline: at(1) }), ["new", "old"]);
  assert.deepEqual(shown({ deadline: at(2) }, { deadline: at(1) }), ["new", "old"]);
  // A newer link that no longer works hides nothing.
  assert.deepEqual(shown({}, { deadline: at(-0.1) }), ["old"]);
  assert.deepEqual(shown({}, { is_active: false }), ["old"]);
  for (const other of [{ variant_name: "Variant B" }, { test_id: "t2" }, { class_id: "7b" }]) assert.deepEqual(shown({}, other), ["new", "old"]);
  // Without a class every link has a count of its own.
  assert.deepEqual(shown({ class_id: null }, { class_id: null }), ["new", "old"]);
});

test("when there are too many links, the oldest undated ones are left out", () => {
  const links = Array.from({ length: MAX_OPEN_LINKS + 5 }, (_, i) => link(`u${i}`, { created_at: at(-i) })).concat(link("dated", { deadline: at(300) }));
  const open = openNow(links, [], NOW);
  assert.equal(open.length, MAX_OPEN_LINKS);
  assert.deepEqual([open[0].id, open.at(-1).id], ["dated", `u${MAX_OPEN_LINKS - 2}`]);
});

test("an undated link counts as forgotten after two weeks, one with a deadline never does", () => {
  const stale = (deadline_at, days) => isStale({ deadline_at, created_at: at(-days) }, NOW);
  assert.deepEqual([stale(null, 13.9), stale(null, 14.1), stale(at(1), 100)], [false, true, false]);
});

test("a class is counted by the whole test and its present list, other links by themselves", () => {
  const classes = [group("7a", [member("s1"), member("s2"), member("s3", null)]), group("7b", [{ ...member("s3"), id: "other" }])];
  const marks = [mark(1, "s1", "a"), mark(2, "s1", "b"), mark(3, "s2", "b"), mark(4, "s3", "b"), mark(5, "gone", "a"), mark(6, "s1", "c", "t2")];
  assert.deepEqual(countLink(link("a", { class_id: "7a" }), classes, marks), { submitted: 3, total: 3 });
  assert.deepEqual(countLink(link("a"), classes, marks), { submitted: 2, total: null });
  assert.deepEqual(countLink(link("b", { emails: ["a@x.kz", "b@x.kz", "c@x.kz", "d@x.kz"] }), classes, marks), { submitted: 3, total: 4 });
  assert.deepEqual(countLink(link("z", { class_id: "empty" }), [group("empty", [])], marks), { submitted: 0, total: null });
});

test("days to the deadline are calendar days, not spans of 24 hours", () => {
  const now = new Date(2026, 9, 24, 23, 30).getTime();
  const days = (...date) => daysUntil(new Date(...date).toISOString(), now);
  assert.deepEqual([days(2026, 9, 24, 23, 59), days(2026, 9, 25, 0, 10), days(2026, 9, 26, 23, 0), days(2026, 10, 1, 8)], [0, 1, 2, 8]);
});

test("the closing time reads right with every number", () => {
  const left = (locale, n) => dictionaries[locale].openLinks.daysLeft(n, "24");
  assert.deepEqual([2, 5, 11, 21, 22].map(n => left("ru", n)), ["осталось 2 дня, до 24", "осталось 5 дней, до 24", "осталось 11 дней, до 24", "остался 21 день, до 24", "осталось 22 дня, до 24"]);
  assert.deepEqual([left("kk", 2), left("en", 2)], ["2 күн қалды, 24-ке дейін", "2 days left, until 24"]);
  const ending = time => dictionaries.kk.openLinks.today(time).match(/-(.+) дейін$/)[1];
  assert.deepEqual(["20:00", "08:05", "13:10", "14:15", "09:20", "18:30", "17:40", "16:45", "12:50", "21:55", "23:59"].map(ending), ["ге", "ке", "ға", "ке", "ға", "ға", "қа", "ке", "ге", "ке", "ға"]);
});

test("the reminder for the whole class blames nobody: those who have submitted are told to do nothing", () => {
  const text = classReminder({ title: "Дроби", language: "russian" }, { url: "https://x.test/s/1", settings: { deadline_at: null } });
  assert.equal(text, "Напоминание о тесте: Дроби\nhttps://x.test/s/1\n\nВойдите через Google с той почтой, которая есть у учителя в списке класса.\nЕсли что-то не получается, напишите учителю.\nЕсли вы уже сдали тест, ничего делать не нужно.");
});

/** A fake database that pages works as PostgREST does and remembers what was asked. */
function fakeDb({ links = [], classes = [], works = [], fail } = {}) {
  const queries = [];
  const db = token => ({ from: table => {
    const query = { table, token, eq: {} };
    queries.push(query);
    const answer = () => {
      if (fail === table) return { data: null, error: { code: "57014" } };
      if (table !== "web_attempts") return { data: table === "web_classes" ? classes : links, error: null };
      return { data: works.filter(row => query.in.includes(row.test_id) && (!query.after || row.id > query.after)).slice(0, Math.min(query.limit, 1000)), error: null };
    };
    const q = {
      select: columns => { query.columns = columns; return q; }, eq: (column, value) => { query.eq[column] = value; return q; },
      in: (_column, values) => { query.in = values; return q; }, gt: (_column, value) => { query.after = value; return q; },
      order: () => q, limit: count => { query.limit = count; return q; }, abortSignal: () => q,
      then: (done, failed) => Promise.resolve().then(answer).then(done, failed),
    };
    return q;
  } });
  return { db, queries };
}
const ask = (db, actor = { id: "teacher", role: "teacher", accessToken: "teacher-token" }) => {
  globalThis.openMocks = { actor, db };
  return GET({ nextUrl: new URL("http://localhost/api/links/open") });
};

test("the route counts beyond one page under the teacher's own token and returns no emails or students", async () => {
  const works = Array.from({ length: 2300 }, (_, n) => mark(n, `s${n}`));
  const { db, queries } = fakeDb({
    links: [link("a", { class_id: "7a", deadline: at(1) }), link("b", { emails: ["secret@x.kz"] })],
    classes: [group("7a", [member("s1"), member("s2299"), member("absent")])], works,
  });
  const response = await ask(db);
  assert.equal(response.status, 200);
  const { links } = await response.json();
  assert.deepEqual(links.map(row => [row.id, row.class_name, row.listed, row.submitted, row.total, row.url]), [
    ["a", "7A", false, 2, 3, "http://localhost/s/token-a"], ["b", null, true, 0, 1, "http://localhost/s/token-b"],
  ]);
  assert.doesNotMatch(JSON.stringify(links), /@|student|s2299/);
  assert.ok(queries.every(query => query.token === "teacher-token"));
  assert.deepEqual(queries[0].eq, { owner_id: "teacher", is_active: true, "web_tests.status": "published" });
  assert.deepEqual(queries[1].eq, { owner_id: "teacher" });
  const reads = queries.slice(2);
  assert.equal(reads.length, 3); // one test once, page by page
  for (const read of reads) assert.deepEqual([read.table, read.columns, read.in], ["web_attempts", "id,test_id,link_id,student_id", ["t1"]]);
});

test("the route is for teachers only, asks for no works without open links and never gives a partial answer", async t => {
  for (const actor of [null, { id: "x", role: "student", accessToken: "x" }]) {
    const { db, queries } = fakeDb();
    assert.equal((await ask(db, actor)).status, 401);
    assert.equal(queries.length, 0);
  }
  const { db, queries } = fakeDb({ links: [link("past", { deadline: at(-1) })] });
  assert.deepEqual(await (await ask(db)).json(), { links: [] });
  assert.equal(queries.length, 2);
  const logged = t.mock.method(console, "error", () => {});
  for (const fail of ["web_share_links", "web_classes", "web_attempts"]) assert.equal((await ask(fakeDb({ links: [link("a")], fail }).db)).status, 503, fail);
  // The log has the code of the error and nothing about the teacher or students.
  assert.deepEqual(logged.mock.calls.map(call => call.arguments[1]), Array(3).fill({ code: "57014" }));
});
