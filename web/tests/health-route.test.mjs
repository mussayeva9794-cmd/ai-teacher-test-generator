import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});

const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_abcdefghijklmnopqrstuvwxyz",
  GROQ_API_KEY: "gsk_abcdefghijklmnopqrstuvwxyz",
  GROQ_MODEL: "openai/gpt-oss-120b",
  CRON_SECRET: "cron_test_secret",
};

async function call(headers = {}) {
  const saved = Object.fromEntries(Object.keys(ENV).map((key) => [key, process.env[key]]));
  Object.assign(process.env, ENV);
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes("groq.com")
    ? Response.json({ data: [{ id: "openai/gpt-oss-120b" }] }) : Response.json([]);
  try {
    const { GET } = await import("../app/api/health/route.ts");
    return await GET(new Request("https://x/api/health", { headers }));
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete process.env[key] : (process.env[key] = value);
  }
}

test("strangers see only ok/degraded", async () => {
  const response = await call();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
  const wrong = await call({ authorization: "Bearer nope" });
  assert.deepEqual(Object.keys(await wrong.json()), ["status"]);
});

test("the cron secret unlocks the details, and they are never cached publicly", async () => {
  const response = await call({ authorization: "Bearer cron_test_secret" });
  const body = await response.json();
  assert.equal(body.status, "ok");
  assert.equal(body.groq_model_available, true);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});
