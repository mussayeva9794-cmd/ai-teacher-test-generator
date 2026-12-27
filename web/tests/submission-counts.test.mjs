import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { countSubmissions, PAGE_SIZE } from "../lib/submission-counts.ts";
import { filterTests } from "../lib/test-filter.ts";

const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.listMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = token => globalThis.listMocks.db(token);"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET } = await import("../app/api/tests/route.ts");

const mark = (n, test_id, percentage) => ({ id: String(n).padStart(6, "0"), test_id, percentage });
const reader = (rows, calls = []) => async (ids, after) => {
  calls.push(ids.length);
  return rows.filter(row => ids.includes(row.test_id) && (!after || row.id > after)).slice(0, PAGE_SIZE);
};

test("only works without a score are to check; zero percent is a score", async () => {
  const counts = await countSubmissions(["a", "b"], reader([mark(1, "a", 0), mark(2, "a", null), mark(3, "a", 80)]));
  assert.deepEqual(Object.fromEntries(counts), { a: { submitted: 3, to_check: 1 }, b: { submitted: 0, to_check: 0 } });
});

test("more than one page of works and more than one hundred tests are counted in full", async () => {
  const ids = Array.from({ length: 150 }, (_, index) => `t${index}`);
  const rows = Array.from({ length: 2000 }, (_, index) => mark(index, "t0", index % 2 ? 50 : null)).concat(mark(9999, "t149", null));
  const calls = [];
  const counts = await countSubmissions(ids, reader(rows, calls));
  assert.deepEqual(counts.get("t0"), { submitted: 2000, to_check: 1000 });
  assert.deepEqual(counts.get("t149"), { submitted: 1, to_check: 1 });
  assert.deepEqual(calls.sort(), [100, 100, 100, 50]);
});

test("a failed page gives no counts at all rather than partial ones", async () => {
  const full = Array.from({ length: PAGE_SIZE }, (_, index) => mark(index, "a", 1));
  assert.equal(await countSubmissions(["a"], async (_, after) => after ? null : full), null);
  assert.equal(await countSubmissions(["a"], async () => { throw new Error("offline"); }), null);
  assert.equal((await countSubmissions([], async () => assert.fail("nothing to read"))).size, 0);
});

test("the to-check view covers every status and ignores tests without counts", () => {
  const tests = [{ status: "archived", to_check: 2 }, { status: "published", to_check: 0 }, { status: "draft" }];
  assert.deepEqual(filterTests(tests, "to_check"), [tests[0]]);
  assert.deepEqual(filterTests(tests, "draft"), [tests[2]]);
  assert.equal(filterTests(tests, "all").length, 3);
});

test("the library is read with the teacher's own token and survives a failed count", async () => {
  const tokens = [];
  const list = async works => {
    const query = result => { const q = { then: (done, failed) => Promise.resolve(result).then(done, failed) }; for (const name of ["select", "eq", "in", "gt", "order", "limit", "abortSignal"]) q[name] = () => q; return q; };
    globalThis.listMocks = {
      actor: { id: "t1", role: "teacher", accessToken: "teacher-token" },
      db: token => { tokens.push(token); return { from: table => query(table === "web_tests" ? { data: [{ id: "a", title: "Дроби" }], error: null } : works) }; },
    };
    const response = await GET(new Request("http://x"));
    assert.equal(response.status, 200);
    return (await response.json()).tests;
  };
  assert.deepEqual(await list({ data: [mark(1, "a", null)], error: null }), [{ id: "a", title: "Дроби", submitted: 1, to_check: 1 }]);
  assert.deepEqual(await list({ data: null, error: { code: "57014" } }), [{ id: "a", title: "Дроби" }]);
  assert.deepEqual([...new Set(tokens)], ["teacher-token"]);
});
