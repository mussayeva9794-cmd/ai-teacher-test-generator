import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quotaErrorResponse, releaseGenerationWindow, reserveGenerationWindow } from "../lib/generation-quota.ts";

const migration = readFileSync(new URL("../supabase_generation_quota_window_refund.sql", import.meta.url), "utf8");
const route = readFileSync(new URL("../app/api/generate/route.ts", import.meta.url), "utf8");
const legacyMigration = readFileSync(new URL("../supabase_launch_hardening.sql", import.meta.url), "utf8");

test("forward-only quota RPCs reserve and return the exact hourly window", () => {
  assert.match(migration, /create or replace function public\.consume_web_generation_quota_v2\(\)\s*returns timestamptz/i);
  assert.match(migration, /on conflict \(owner_id, window_start\) do update[\s\S]*?attempt_count\s*<\s*5[\s\S]*?returning window_start into reserved_window/i);
  assert.match(migration, /grant execute on function public\.consume_web_generation_quota_v2\(\) to authenticated/i);
  assert.doesNotMatch(migration, /drop function public\.(consume|release)_web_generation_quota\(/i);
  assert.match(legacyMigration, /create or replace function public\.consume_web_generation_quota\(\)/i);
});

test("refund locks and changes only the DB-returned reservation window", () => {
  const release = migration.match(/create or replace function public\.release_web_generation_quota_v2\(p_owner_id uuid, p_window_start timestamptz\)[\s\S]*?\$\$;/i)?.[0];
  assert.ok(release);
  assert.match(release, /auth\.role\(\)[\s\S]*service_role/i);
  assert.match(release, /where owner_id = p_owner_id and window_start = p_window_start\s*for update/i);
  assert.equal((release.match(/where owner_id = p_owner_id and window_start = p_window_start/g) || []).length, 3);
  assert.doesNotMatch(release, /date_trunc\s*\(|current_window|window_start\s*=\s*now\(\)/i);
  assert.match(migration, /revoke all on function public\.release_web_generation_quota_v2\(uuid, timestamptz\) from public, anon, authenticated, service_role/i);
  assert.match(migration, /grant execute on function public\.release_web_generation_quota_v2\(uuid, timestamptz\) to service_role/i);
});

test("generation fails closed without a reservation and refunds on both failure paths", () => {
  assert.match(route, /const reservation = await reserveGenerationWindow\(db\)/);
  assert.match(route, /if \(reservation\.status !== "allowed"\) return quotaErrorResponse\(reservation\);/);
  assert.equal(quotaErrorResponse({ status: "limited" }).status, 429);
  assert.equal(quotaErrorResponse({ status: "unavailable" }).status, 503);
  assert.match(route, /releaseGenerationWindow\(adminClient, actor\.id, window\)/);
  assert.equal((route.match(/await releaseQuota\(\)/g) || []).length, 2);
});

test("the reservation helper returns only the DB-issued window and fails closed", async () => {
  const calls = [];
  const ok = { rpc: async (...args) => { calls.push(args); return { data: "2026-10-27T10:00:00+00:00", error: null }; } };
  assert.deepEqual(await reserveGenerationWindow(ok), { status: "allowed", window: "2026-10-27T10:00:00+00:00", kind: "generate" });
  assert.deepEqual(calls, [["consume_web_generation_quota_v2"]]);
  assert.deepEqual(await reserveGenerationWindow({ rpc: async () => ({ data: null, error: null }) }), { status: "limited", kind: "generate" });
  assert.deepEqual(await reserveGenerationWindow({ rpc: async () => ({ data: true, error: null }) }), { status: "unavailable", kind: "generate" });
  assert.deepEqual(await reserveGenerationWindow({ rpc: async () => ({ data: null, error: { code: "42501" } }) }), { status: "unavailable", kind: "generate" });
  assert.deepEqual(await reserveGenerationWindow({ rpc: async () => { throw new Error("network"); } }), { status: "unavailable", kind: "generate" });

  const released = [];
  await releaseGenerationWindow(() => ({ rpc: async (...args) => { released.push(args); return { error: null }; } }), "teacher-id", "w1");
  assert.deepEqual(released, [["release_web_generation_quota_v2", { p_owner_id: "teacher-id", p_window_start: "w1" }]]);
  // A missing server key while building the client is logged, never thrown.
  await releaseGenerationWindow(() => { throw new Error("SUPABASE_SECRET_KEY is missing"); }, "teacher-id", "w1");
});

const lightMigration = readFileSync(new URL("../supabase_light_ai_quota.sql", import.meta.url), "utf8");

test("light AI actions have their own counter with a cap of 30 and the same safeguards", () => {
  assert.match(lightMigration, /create table if not exists public\.web_light_ai_quota/i);
  assert.match(lightMigration, /attempt_count between 1 and 30/i);
  assert.match(lightMigration, /on conflict \(owner_id, window_start\) do update[\s\S]*?attempt_count\s*<\s*30[\s\S]*?returning window_start into reserved_window/i);
  assert.match(lightMigration, /enable row level security/i);
  assert.match(lightMigration, /grant execute on function public\.consume_web_light_quota\(\) to authenticated/i);
  assert.match(lightMigration, /revoke all on function public\.release_web_light_quota\(uuid, timestamptz\) from public, anon, authenticated, service_role/i);
  assert.match(lightMigration, /grant execute on function public\.release_web_light_quota\(uuid, timestamptz\) to service_role/i);
  // Creating a whole test keeps the old counter and its cap of 5.
  assert.doesNotMatch(lightMigration, /public\.web_generation_quota/);
});

test("light actions reserve and refund on the light counter; the test limit is untouched", async () => {
  const calls = [];
  const db = { rpc: async (...args) => { calls.push(args); return { data: "w1", error: null }; } };
  assert.deepEqual(await reserveGenerationWindow(db, "light"), { status: "allowed", window: "w1", kind: "light" });
  assert.deepEqual(calls, [["consume_web_light_quota"]]);
  const released = [];
  await releaseGenerationWindow(() => ({ rpc: async (...args) => { released.push(args); return { error: null }; } }), "teacher-id", "w1", "light");
  assert.deepEqual(released, [["release_web_light_quota", { p_owner_id: "teacher-id", p_window_start: "w1" }]]);
  const limited = await reserveGenerationWindow({ rpc: async () => ({ data: null, error: null }) }, "light");
  assert.deepEqual(limited, { status: "limited", kind: "light" });
  const response = quotaErrorResponse(limited);
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /30 requests per hour/);
});

test("before the light-limit migration is applied, light actions share the test limit instead of failing", async () => {
  const calls = [];
  const db = { rpc: async (name) => { calls.push(name); return name === "consume_web_light_quota" ? { data: null, error: { code: "PGRST202" } } : { data: "w2", error: null }; } };
  assert.deepEqual(await reserveGenerationWindow(db, "light"), { status: "allowed", window: "w2", kind: "generate" });
  assert.deepEqual(calls, ["consume_web_light_quota", "consume_web_generation_quota_v2"]);
  // Any other database error still fails closed.
  const broken = await reserveGenerationWindow({ rpc: async () => ({ data: null, error: { code: "42501" } }) }, "light");
  assert.equal(broken.status, "unavailable");
});

test("only whole-test generation uses the test counter; every light route uses the light one", () => {
  for (const file of ["app/api/solve/route.ts", "app/api/sources/ocr/route.ts", "app/api/tests/[id]/regenerate/route.ts", "app/api/tests/[id]/attempts/suggest/route.ts"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /reserveGenerationWindow\(.*"light"\)/, file);
    assert.match(source, /reservation\.kind/, file);
  }
  assert.doesNotMatch(route, /"light"/);
});
