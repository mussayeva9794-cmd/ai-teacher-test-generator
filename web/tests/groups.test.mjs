import test from "node:test";
import assert from "node:assert/strict";
import { fittingValue, groupsText, MIN_PRESENT, splitIntoGroups, splitLimit, syncOrder } from "../lib/groups.ts";
import { shuffled } from "../lib/student-picker.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const ids = count => Array.from({ length: count }, (_, i) => `m${i + 1}`);
const sizes = (count, by, value) => splitIntoGroups(ids(count), by, value).map(group => group.length).sort((a, b) => a - b);

test("whatever is chosen, everyone is in one group, sizes differ by one at most and nobody is alone", () => {
  for (let present = MIN_PRESENT; present <= 45; present++) for (const by of ["count", "size"]) for (let value = 1; value <= 50; value++) {
    const groups = splitIntoGroups(ids(present), by, value), counted = groups.map(group => group.length), about = `${present} ${by} ${value}`;
    assert.deepEqual(groups.flat(), ids(present), about);
    assert.ok(groups.length >= 2, about);
    assert.ok(Math.min(...counted) >= 2, about);
    assert.ok(Math.max(...counted) - Math.min(...counted) <= 1, about);
    if (by === "count" && value >= 2 && value <= splitLimit(present, by)) assert.equal(groups.length, value, about);
    if (by === "size" && value >= 2 && present % value === 0 && present > value) assert.ok(counted.every(size => size === value), about);
  }
});

test("students who are left over join the others", () => {
  assert.deepEqual(sizes(7, "size", 2), [2, 2, 3]);
  assert.deepEqual(sizes(11, "size", 4), [3, 4, 4]);
  assert.deepEqual(sizes(10, "size", 4), [3, 3, 4]);
  assert.deepEqual(sizes(8, "size", 3), [2, 3, 3]);
  assert.deepEqual(sizes(7, "size", 3), [3, 4]);
  assert.deepEqual(sizes(5, "size", 2), [2, 3]);
  assert.deepEqual(sizes(30, "count", 4), [7, 7, 8, 8]);
});

test("fewer than four students are not split", () => {
  for (let present = 0; present < MIN_PRESENT; present++) for (const by of ["count", "size"]) assert.deepEqual(splitIntoGroups(ids(present), by, 2), []);
});

test("a number too large for those present is lowered, and asking for larger groups never gives more of them", () => {
  assert.equal(fittingValue(30, "count", 6), 6);
  assert.equal(fittingValue(9, "count", 6), 4);
  assert.equal(fittingValue(9, "size", 6), 5);
  assert.equal(fittingValue(2, "count", 6), 2);
  for (let present = MIN_PRESENT; present <= 45; present++) for (let size = 3; size <= splitLimit(present, "size"); size++) {
    assert.ok(splitIntoGroups(ids(present), "size", size).length <= splitIntoGroups(ids(present), "size", size - 1).length, `${present} by ${size}`);
  }
});

test("the shuffled order decides the groups, so the same order gives them again", () => {
  const order = shuffled(ids(6), () => 0);
  assert.deepEqual(order, ["m2", "m3", "m4", "m5", "m6", "m1"]);
  assert.deepEqual(splitIntoGroups(order, "count", 2), [["m2", "m3", "m4"], ["m5", "m6", "m1"]]);
  assert.deepEqual(splitIntoGroups(order, "count", 2), splitIntoGroups(order, "size", 3));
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
