import test from "node:test";
import assert from "node:assert/strict";
import { bringBack, callNext, markAbsent, nextRound, pickerStudents, readRound, resumeRound, saveRound, shuffled, startRound, syncRound } from "../lib/student-picker.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const first = () => 0;
const last = below => below - 1; // leaves a list as it is
const ids = count => Array.from({ length: count }, (_, i) => `m${i + 1}`);
const everyone = round => [...round.queue, ...round.called, ...round.absent, ...round.current ? [round.current] : []].sort();
const finished = round => { while (round.current) round = callNext(round); return round; };

test("every order of a shuffle comes from exactly one run of random numbers", () => {
  const orders = new Set();
  for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 2; c++) {
    const numbers = [a, b, c];
    orders.add(shuffled(ids(4), below => { const value = numbers.shift(); assert.ok(value < below); return value; }).join());
  }
  assert.equal(orders.size, 24);
  const list = ids(3);
  shuffled(list, first);
  assert.deepEqual(list, ids(3));
});

test("the browser's random numbers call each student first about equally often", () => {
  const counts = {};
  for (let i = 0; i < 6000; i++) { const { current } = startRound(ids(3)); counts[current] = (counts[current] || 0) + 1; }
  for (const id of ids(3)) assert.ok(counts[id] > 1700 && counts[id] < 2300, JSON.stringify(counts));
});

test("nobody repeats until everyone has been called, in a class of 2 and of 40", () => {
  for (const count of [2, 40]) {
    let round = startRound(ids(count));
    const seen = [];
    while (round.current) { seen.push(round.current); assert.equal(round.queue.length, count - seen.length); round = callNext(round); }
    assert.deepEqual([...seen].sort(), ids(count).sort());
    assert.deepEqual(round.called, seen);
    assert.equal(callNext(round), round);
    assert.equal(markAbsent(round), round);
  }
});

test("a new round never starts with the student called last, and the others start it equally often", () => {
  const done = finished(startRound(ids(4), last));
  assert.equal(done.called.at(-1), "m4");
  const starts = {};
  for (let a = 0; a < 4; a++) for (let b = 0; b < 3; b++) for (let c = 0; c < 2; c++) for (let d = 0; d < 3; d++) {
    const numbers = [a, b, c, d];
    const { current, called } = nextRound(done, () => numbers.shift());
    assert.deepEqual(called, []);
    starts[current] = (starts[current] || 0) + 1;
  }
  assert.deepEqual(starts, { m1: 24, m2: 24, m3: 24 });
  for (let i = 0; i < 50; i++) assert.equal(nextRound(finished(startRound(ids(2), last))).current, "m1");
  assert.equal(nextRound(finished(startRound(["only"]))).current, "only");
});

test("an absent student gives way to another, stays out of new rounds and can come back", () => {
  let round = markAbsent(callNext(startRound(ids(4), last)));
  assert.deepEqual([round.current, round.queue, round.called, round.absent], ["m3", ["m4"], ["m1"], ["m2"]]);
  round = nextRound(finished(round));
  assert.deepEqual(everyone(round), ids(4));
  assert.deepEqual(round.absent, ["m2"]);
  round = bringBack(round, "m2", first);
  assert.deepEqual([round.absent, round.queue[0]], [[], "m2"]);
  assert.equal(bringBack(round, "m2"), round);
  // After the end of a round the one who came late has not answered yet.
  round = bringBack(finished(markAbsent(startRound(ids(3), last))), "m1");
  assert.deepEqual([round.current, round.queue, round.called], ["m1", [], ["m2", "m3"]]);
});

test("with everyone absent there is nobody to call until somebody is back", () => {
  let round = markAbsent(markAbsent(startRound(ids(2), last)));
  assert.deepEqual([round.current, round.queue, round.called, round.absent], [null, [], [], ids(2)]);
  round = bringBack(round, "m2");
  assert.deepEqual([round.current, round.absent], ["m2", ["m1"]]);
});

test("a round follows the class list", () => {
  const round = callNext(startRound(ids(4), last)); // m1 called, m2 now
  assert.equal(syncRound(round, ids(4)), round);
  const added = syncRound(round, [...ids(4), "new"], first);
  assert.deepEqual([added.current, added.queue], ["m2", ["new", "m3", "m4"]]);
  const removed = syncRound(round, ["m3", "m4"]);
  assert.deepEqual([removed.current, removed.queue, removed.called], ["m3", ["m4"], []]);
  assert.deepEqual(syncRound(markAbsent(round), ["m3", "m4"]).absent, []);
});

test("a round goes on for one day only", () => {
  const round = callNext(startRound(ids(3), last));
  assert.equal(resumeRound(round, ids(3)), round);
  assert.deepEqual(resumeRound({ ...round, day: "Mon Sep 07 2026" }, ids(3)).called, []);
  assert.deepEqual(everyone(resumeRound(null, ids(3))), ids(3));
});

test("the tab keeps the round, and broken or blocked storage only loses it", t => {
  const store = new Map();
  const works = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  globalThis.window = { sessionStorage: works };
  t.after(() => { delete globalThis.window; });
  const round = markAbsent(callNext(startRound(ids(4))));
  assert.equal(readRound("c1"), null);
  saveRound("c1", round);
  assert.deepEqual(readRound("c1"), round);
  assert.equal(readRound("c2"), null);
  saveRound("c1", finished(round));
  assert.deepEqual(readRound("c1"), finished(round));
  const [key] = store.keys();
  const broken = [{}, { ...round, queue: "m1" }, { ...round, queue: [5] }, { ...round, called: undefined }, { ...round, absent: [round.current] }, { ...round, current: undefined }, { ...round, current: null, queue: ["m1"], called: [], absent: [] }];
  for (const value of ["{", "null", "5", ...broken.map(value => JSON.stringify(value))]) { store.set(key, value); assert.equal(readRound("c1"), null, value); }
  const blocked = () => { throw new Error("blocked"); };
  globalThis.window = { sessionStorage: { getItem: blocked, setItem: blocked } };
  saveRound("c1", round);
  assert.equal(readRound("c1"), null);
});

test("an email is never a label; nameless students and namesakes carry their number in the list", () => {
  const members = [{ id: "a", name: "Ким  Ян " }, { id: "b", name: null }, { id: "c", name: "anna@school.kz" }, { id: "d", name: "Асель Нұр" }, { id: "e", name: "ким ян" }, { id: "f", name: "  " }]
    .map(member => ({ ...member, email: `${member.id}@school.kz` }));
  const students = pickerStudents(members, dictionaries.ru.classes.picker.student);
  assert.deepEqual(students.map(({ label }) => label), ["Ким Ян (№\u00a01)", "Ученик №\u00a02", "Ученик №\u00a03", "Асель Нұр", "ким ян (№\u00a05)", "Ученик №\u00a06"]);
  assert.deepEqual(students.filter(({ numbered }) => !numbered).map(({ id }) => id), ["d"]);
  assert.doesNotMatch(JSON.stringify(students), /@/);
});
