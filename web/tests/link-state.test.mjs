import test from "node:test";
import assert from "node:assert/strict";
import { linkState, localInputValue } from "../lib/link-state.ts";

const deadline = "2026-10-20T10:00:00.000Z", at = Date.parse(deadline);
const link = (is_active, deadline_at) => ({ is_active, settings: { deadline_at } });

test("a link is open until its deadline, and closing it comes first", () => {
  assert.equal(linkState(link(true, deadline), at - 1), "open");
  assert.equal(linkState(link(true, deadline), at), "expired");
  assert.equal(linkState(link(false, deadline), at), "closed");
  assert.equal(linkState(link(true, null), at), "open");
  assert.equal(linkState({ is_active: true, settings: null }, at), "open");
});

test("the deadline field holds local time, on both sides of a clock change", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "Asia/Almaty";
    assert.equal(localInputValue(at), "2026-10-20T15:00");
    process.env.TZ = "Europe/Berlin";
    for (const [utc, local] of [["2026-07-01T10:00Z", "2026-07-01T12:00"], ["2026-12-01T10:00Z", "2026-12-01T11:00"]]) {
      assert.equal(localInputValue(Date.parse(utc)), local);
      assert.equal(new Date(local).getTime(), Date.parse(utc));
    }
  } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
});
