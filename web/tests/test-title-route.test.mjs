import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// PATCH /api/tests/[id]: a blank title is refused, requests that leave the title alone are not.
const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => ({ id: 't1', role: 'teacher', accessToken: 'x' }); export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = () => globalThis.titleDb;"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { PATCH } = await import("../app/api/tests/[id]/route.ts");

async function patch(body) {
  const updates = [];
  const query = { eq: () => query, select: () => query, maybeSingle: async () => ({ data: { id: "test1" }, error: null }) };
  globalThis.titleDb = { from: () => ({ update: (values) => { updates.push(values); return query; } }) };
  const response = await PATCH(new Request("http://x", { method: "PATCH", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "test1" }) });
  return { status: response.status, error: (await response.json()).error, updates };
}

test("a blank title is refused and nothing is written", async () => {
  for (const title of ["", "  \n", null]) {
    assert.deepEqual(await patch({ title, status: "published" }), { status: 400, error: "Test title is required.", updates: [] });
  }
});

test("a title is trimmed; archiving without a title in the request still works", async () => {
  assert.equal((await patch({ title: "  Дроби " })).updates[0].title, "Дроби");
  const archived = await patch({ status: "archived" });
  assert.equal(archived.status, 200);
  assert.equal("title" in archived.updates[0], false);
});
