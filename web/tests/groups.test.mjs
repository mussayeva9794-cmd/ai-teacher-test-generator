import test from "node:test";
import assert from "node:assert/strict";
import { groupsText, MIN_PRESENT, reshuffled, shownValue, splitIntoGroups, splitOptions, syncOrder } from "../lib/groups.ts";
import { shuffled } from "../lib/student-picker.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const ids = count => Array.from({ length: count }, (_, i) => `m${i + 1}`);
const sizes = (count, by, value, absent = []) => splitIntoGroups(ids(count), absent, by, value).map(group => group.length).sort((a, b) => a - b);
const WAYS = ["count", "size"];
/** Several ways to be away: the first, the last, every second, every third, and scattered over the class. */
const absences = (order, away) => [order.slice(0, away), order.slice(order.length - away), ...[2, 3, 7].map(step => order.map((id, i) => [(i * step) % (order.length + 1), id]).sort((a, b) => a[0] - b[0]).slice(0, away).map(([, id]) => id))];
/** How many of those present before and after have a new group: the groups are matched by the members they kept. */
function moved(before, after) {
  const home = new Map(before.flatMap((group, i) => group.map(id => [id, i])));
  return after.reduce((sum, group) => {
    const from = {};
    for (const id of group) from[home.get(id)] = (from[home.get(id)] || 0) + 1;
    return sum + group.length - Math.max(...Object.values(from));
  }, 0);
}

test("for every class, absence and choice: everyone present is in one group, sizes differ by one at most and nobody is alone", () => {
  for (let total = MIN_PRESENT; total <= 45; total++) for (let away = 0; away <= total - MIN_PRESENT; away++) for (const absent of absences(ids(total), away)) {
    const present = total - away, here = ids(total).filter(id => !absent.includes(id)).sort().join();
    for (const by of WAYS) for (let value = 2; value <= 23; value++) {
      const groups = splitIntoGroups(ids(total), absent, by, value), counted = groups.map(group => group.length), least = Math.min(...counted);
      if (groups.flat().sort().join() !== here || groups.length < 2 || least < 2 || Math.max(...counted) - least > 1) assert.fail(`${total} without ${absent} ${by} ${value}: ${counted}`);
      const shown = shownValue(present, by, value);
      if (by === "count" ? groups.length !== shown : !counted.includes(shown)) assert.fail(`${total} without ${away} ${by} ${value}: shown ${shown}, got ${counted}`);
    }
  }
});

test("students who are left over join the others", () => {
  assert.deepEqual(sizes(7, "size", 2), [2, 2, 3]);
  assert.deepEqual(sizes(11, "size", 4), [3, 4, 4]);
  assert.deepEqual(sizes(10, "size", 4), [3, 3, 4]);
  assert.deepEqual(sizes(8, "size", 3), [2, 3, 3]);
  assert.deepEqual(sizes(7, "size", 3), [3, 4]);
  assert.deepEqual(sizes(30, "count", 4), [7, 7, 8, 8]);
  assert.deepEqual(sizes(8, "size", 2, ["m3"]), [2, 2, 3]);
});

test("one absent student moves one other at most, and nobody when the group can stay", () => {
  // Pairs: the partner left alone joins another pair. Larger groups simply become smaller.
  for (const [by, value, limit] of [["size", 2, 1], ["count", 4, 0], ["size", 4, 0]]) {
    const before = splitIntoGroups(ids(28), [], by, value);
    for (const id of ids(28)) {
      const after = splitIntoGroups(ids(28), [id], by, value);
      assert.ok(moved(before, after) <= limit, `${by} ${value} without ${id}: ${moved(before, after)}`);
      // The numbers of the other groups stay too, except for the last one, which takes the free number.
      const renumbered = after.filter((group, i) => !group.some(member => before[i].includes(member))).length;
      assert.ok(renumbered <= limit, `${by} ${value} without ${id}`);
    }
  }
});

test("an absence in a class of any size moves no more students than one group holds", () => {
  for (let total = 5; total <= 45; total++) for (const by of WAYS) for (const value of splitOptions(total, by)) {
    const before = splitIntoGroups(ids(total), [], by, value), largest = Math.max(...before.map(group => group.length));
    for (const id of ids(total)) assert.ok(moved(before, splitIntoGroups(ids(total), [id], by, value)) < largest, `${total} ${by} ${value} without ${id}`);
  }
});

test("the order, absences and settings decide the groups: a student who is back finds the same ones", () => {
  const order = shuffled(ids(6), () => 0);
  assert.deepEqual(splitIntoGroups(order, [], "count", 2), [["m2", "m3", "m4"], ["m5", "m6", "m1"]]);
  assert.deepEqual(splitIntoGroups(order, ["m3"], "count", 2), [["m2", "m4"], ["m5", "m6", "m1"]]);
  assert.deepEqual(splitIntoGroups(order, ["m3", "m2"], "count", 2), [["m4", "m1"], ["m5", "m6"]]);
  assert.deepEqual(splitIntoGroups(order, ["m2", "m3"], "count", 2), splitIntoGroups(order, ["m3", "m2"], "count", 2));
  assert.deepEqual(order, ["m2", "m3", "m4", "m5", "m6", "m1"]);
});

test("fewer than four students are not split", () => {
  for (let total = 0; total < 9; total++) for (const by of WAYS) assert.deepEqual(splitIntoGroups(ids(total), ids(total).slice(3), by, 2), []);
});

test("only numbers that come true are offered, and the shown one is always among them", () => {
  assert.deepEqual(splitOptions(7, "count"), [2, 3]);
  assert.deepEqual(splitOptions(7, "size"), [2, 3, 4]);
  assert.deepEqual(splitOptions(28, "size"), [2, 3, 4, 5, 6, 7, 9, 10, 14]);
  assert.equal(shownValue(28, "size", 12), 14);
  assert.equal(shownValue(9, "count", 6), 4);
  for (let present = MIN_PRESENT; present <= 45; present++) for (const by of WAYS) {
    const options = splitOptions(present, by);
    for (const value of options) assert.ok(by === "count" ? sizes(present, by, value).length === value : sizes(present, by, value).includes(value), `${present} ${by} ${value}`);
    for (let value = 2; value <= 23; value++) {
      const shown = shownValue(present, by, value);
      assert.ok(options.includes(shown), `${present} ${by} ${value}`);
      assert.deepEqual(sizes(present, by, shown), sizes(present, by, value), `${present} ${by} ${value}`);
    }
  }
});

test("shuffling again gives other groups, and gives up after a while", () => {
  const pairs = order => splitIntoGroups(order, [], "size", 2);
  const partner = order => pairs(order).find(group => group.includes("m1")).find(id => id !== "m1");
  for (let i = 0; i < 300; i++) assert.notEqual(partner(reshuffled(ids(4), pairs)), "m2");
  // Two shuffles that keep the pairs, the second in another order, and then a real one.
  const numbers = [3, 2, 1, 2, 2, 1, 1, 2, 1];
  const next = reshuffled(ids(4), pairs, () => numbers.shift());
  assert.deepEqual(numbers, []);
  assert.notEqual(partner(next), "m2");
  let calls = 0;
  assert.deepEqual(reshuffled(ids(4), pairs, below => { calls++; return below - 1; }), ids(4));
  assert.equal(calls, 90);
});

test("the order follows the class list and moves nobody else", () => {
  assert.deepEqual(syncOrder(["m3", "m1", "m2"], ["m1", "m3", "m4"]), ["m3", "m1", "m4"]);
  assert.deepEqual(syncOrder([], ids(2)), ids(2));
});

test("the copied list names each group in the interface language", () => {
  const groups = [["Ахметов Нұрлан", "Ким Виктор"], ["Әбенова Әсел", "Серікова Айгерім"]];
  assert.equal(groupsText("7А", groups, dictionaries.ru.classes.groups.group), "7А\nГруппа 1: Ахметов Нұрлан, Ким Виктор\nГруппа 2: Әбенова Әсел, Серікова Айгерім");
  assert.match(groupsText("7А", groups, dictionaries.kk.classes.groups.group), /^1-топ: /m);
});
