import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MY_ATTEMPTS_LIMIT, mySummary } from "../lib/my-summary.ts";

const work = (id, percentage, extra = {}) => ({
  id, title: `Test ${id}`, topic: null, submitted_at: "2026-10-01T10:00:00Z", href: `/s/${id}`,
  score: typeof percentage === "number" ? { state: "shown", percentage } : { state: percentage }, ...extra,
});

test("no summary with fewer than two visible scores", () => {
  assert.equal(mySummary([]), null);
  assert.equal(mySummary([work("a", 90), work("b", "hidden"), work("c", "pending")]), null);
  assert.ok(mySummary([work("a", 90), work("b", 0)]));
});

test("hidden and pending works are only counted, never averaged, listed or suggested", () => {
  const summary = mySummary([work("a", "hidden"), work("b", 80), work("c", "pending"), work("d", 51), work("e", NaN)]);
  assert.deepEqual([summary.submitted, summary.uncounted, summary.average, summary.best, summary.capped], [5, 3, 65.5, 80, false]);
  assert.deepEqual(summary.recent.map(row => row.id), ["d", "b"]);
  assert.deepEqual(summary.revisit.map(row => row.id), ["d"]);
});

test("the average has at most two decimals, stays between the results and is 100 only when all are", () => {
  const average = (...percentages) => mySummary(percentages.map((percentage, i) => work(String(i), percentage))).average;
  assert.equal(average(66.67, 66.67), 66.67);
  assert.equal(average(33.33, 33.33, 33.33), 33.33);
  assert.equal(average(90, 45.5, 60), 65.17);
  assert.equal(average(100, 99), 99.5);
  assert.equal(average(...Array(199).fill(100), 99.99), 99.99);
  assert.equal(average(100, 100), 100);
  assert.equal(average(0, 0), 0);
});

test("the last five visible results run from oldest to newest", () => {
  const summary = mySummary([1, 2, 3, 4, 5, 6].map(n => work(String(n), 70 + n)));
  assert.deepEqual(summary.recent.map(row => row.id), ["5", "4", "3", "2", "1"]);
  assert.deepEqual(summary.revisit, []);
});

test("up to three lowest results below 70% are worth revisiting, lowest first", () => {
  const summary = mySummary([work("a", 69.99), work("b", 70), work("c", 20), work("d", 50), work("e", 60, { href: null })]);
  assert.deepEqual(summary.revisit.map(row => [row.id, row.href]), [["c", "/s/c"], ["d", "/s/d"], ["e", null]]);
});

test("of works with the same title and topic only the newest visible one decides", () => {
  const same = { title: "Дроби", topic: "Математика" };
  assert.deepEqual(mySummary([work("new", 90, same), work("old", 30, same)]).revisit, []);
  assert.deepEqual(mySummary([work("wait", "pending", same), work("new", 40, same), work("old", 95, same)]).revisit.map(row => row.id), ["new"]);
  assert.deepEqual(mySummary([work("new", 90, same), work("other", 30, { ...same, topic: "Физика" })]).revisit.map(row => row.id), ["other"]);
  const route = readFileSync(new URL("../app/api/tests/[id]/duplicate/route.ts", import.meta.url), "utf8");
  const words = [...route.match(/COPY_WORD[^{]*\{([^}]*)\}/)[1].matchAll(/"([^"]+)"/g)].map(match => match[1]);
  assert.ok(words.length >= 2);
  for (const word of words) assert.deepEqual(mySummary([work("new", 90, { ...same, title: `Дроби (${word})` }), work("old", 30, same)]).revisit, [], word);
});

test("the summary relies on the order and limit of the student's list", () => {
  const route = readFileSync(new URL("../app/api/my/attempts/route.ts", import.meta.url), "utf8");
  assert.match(route, new RegExp(`MAX_SHOWN = ${MY_ATTEMPTS_LIMIT};`));
  assert.match(route, /\.order\("submitted_at", \{ ascending: false \}\)\.limit\(MAX_SHOWN\)/);
  assert.equal(mySummary(Array.from({ length: MY_ATTEMPTS_LIMIT }, (_, i) => work(String(i), 80))).capped, true);
});
