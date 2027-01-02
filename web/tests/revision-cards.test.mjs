import test from "node:test";
import assert from "node:assert/strict";
import { cardOptions, gradeCard, hardRound, loadRevision, readKnown, REVISION_TESTS, reviewCards, saveKnown, startRound } from "../lib/revision-cards.ts";

const item = (id, score, more = {}) => ({ id, question: `Question ${id}`, given: "1", correct: "2", explanation: "", score, checked: false, typed: true, ...more });
const attempt = (id, more = {}) => ({ id, title: `Test ${id}`, topic: null, submitted_at: "2026-10-01T10:00:00Z", score: { state: "hidden" }, href: `/s/token-${id}`, review: true, ...more });
const cards = (...ids) => ids.map(id => ({ id }));

test("only questions with an answer to open become cards, dictations never do", () => {
  const made = reviewCards(attempt("a"), [
    item("q1", 1), item("q2", 0), item("q3", null), item("q4", 0, { correct: "" }), item("q5", null, { correct: "", explanation: "Why" }), item("q6", 0.5, { dictation: { reference: "x" } }),
  ]);
  assert.deepEqual(made.map(card => [card.id, card.mistake]), [["a:q1", false], ["a:q2", true], ["a:q3", false], ["a:q5", false]]);
});

test("mistakes of all tests come before everything else", async () => {
  const reviews = { a: [item("q1", 1), item("q2", 0)], b: [item("q1", 0.5), item("q2", 1)] };
  const { cards: loaded, failed } = await loadRevision(async () => [attempt("a"), attempt("b")], async path => ({ submitted: true, review: reviews[path.match(/token-(\w)/)[1]] }));
  assert.deepEqual(loaded.map(card => card.id), ["a:q2", "b:q1", "a:q1", "b:q2"]);
  assert.equal(failed, 0);
});

test("only the latest tests with an open review are opened, a few at a time", async () => {
  const all = [...Array.from({ length: 15 }, (_, i) => attempt(`closed${i}`, { review: false })), ...Array.from({ length: 20 }, (_, i) => attempt(`n${i}`))];
  const opened = [];
  let running = 0, most = 0;
  await loadRevision(async () => all, async path => {
    opened.push(path); most = Math.max(most, ++running);
    await new Promise(resolve => setTimeout(resolve, 1));
    running -= 1;
    return { submitted: true, review: [] };
  });
  assert.deepEqual(opened, Array.from({ length: REVISION_TESTS }, (_, i) => `/api/share/token-n${i}?start=after_fullscreen`));
  assert.ok(most <= 4);
});

test("a test given for a retake or closed meanwhile is never opened", async () => {
  const all = Array.from({ length: 8 }, (_, i) => attempt(`n${i}`));
  const opened = [];
  let lists = 0;
  const { failed } = await loadRevision(async () => lists++ ? all.filter(({ id }) => id !== "n5").map(a => a.id === "n6" ? { ...a, href: null, review: false } : a) : all,
    async path => { opened.push(path.match(/n\d/)[0]); return { submitted: true, review: [] }; });
  assert.deepEqual(opened, ["n0", "n1", "n2", "n3", "n4", "n7"]);
  assert.equal(failed, 0);
});

test("without a fresh list nothing more is opened", async () => {
  let lists = 0, opened = 0;
  const { cards: loaded, failed } = await loadRevision(async () => { if (lists++) throw new Error("offline"); return Array.from({ length: 10 }, (_, i) => attempt(`n${i}`)); },
    async () => { opened += 1; return { submitted: true, review: [item("q1", 0)] }; });
  assert.deepEqual([opened, loaded.length, failed], [4, 4, 6]);
});

test("one broken test does not spoil the rest, and an unsubmitted or closed review gives no cards", async () => {
  const replies = { a: () => { throw new Error("503"); }, b: () => ({ submitted: true, review: [item("q1", 0)] }), c: () => ({ submitted: true }), d: () => ({ submitted: false, review: [item("q1", 0)] }) };
  const { cards: loaded, failed } = await loadRevision(async () => Object.keys(replies).map(id => attempt(id)), async path => replies[path.match(/token-(\w)/)[1]]());
  assert.deepEqual(loaded.map(card => card.id), ["b:q1"]);
  assert.equal(failed, 1);
});

test("an order or pairs without their items is left out, a typed chain stays", () => {
  const choice = { typed: undefined };
  const made = reviewCards(attempt("a"), [
    item("order", 0, { ...choice, given: "", correct: "а → б → в" }), item("pairs", 0, { ...choice, given: "", correct: "x → 1; y → 2" }),
    item("answered", 0, { ...choice, given: "б → а → в", correct: "а → б → в" }), item("half", 0, { ...choice, given: "x → 2; y → —", correct: "x → 1; y → 2" }),
    item("typed", 0, { given: "", correct: "A → B" }), item("options", 0, { ...choice, given: "", correct: "Астана" }),
  ]);
  assert.deepEqual(made.map(card => card.item.id), ["answered", "half", "typed", "options"]);
});

test("options never show the right order or pairs", () => {
  const base = { explanation: "", score: 1, checked: false, id: "q", question: "?" };
  assert.deepEqual(cardOptions({ ...base, given: "Верно", correct: "Неверно" }), [["Верно", "Неверно"]]);
  assert.deepEqual(cardOptions({ ...base, given: "в → а → б", correct: "в → а → б" }), [["а", "б", "в"]]);
  assert.deepEqual(cardOptions({ ...base, given: "x → 2; y → 1", correct: "x → 2; y → 1" }), [["x", "y"], ["1", "2"]]);
  // Alphabetical order that happens to be the key is never shown.
  assert.deepEqual(cardOptions({ ...base, given: "1718 → 1465 → 1991", correct: "1465 → 1718 → 1991" }), [["1718", "1991", "1465"]]);
  assert.deepEqual(cardOptions({ ...base, given: "x → 2; y → 1", correct: "x → 1; y → 2" }), [["x", "y"], ["2", "1"]]);
  assert.deepEqual(cardOptions({ ...base, given: "б → а", correct: "а → б" }), [["б", "а"]]);
  assert.deepEqual(cardOptions({ ...base, given: "а → б → а", correct: "а → а → б" }), [["а", "б", "а"]]);
  assert.deepEqual(cardOptions({ ...base, given: "а → а", correct: "а → а" }), [["а", "а"]]);
  assert.deepEqual(cardOptions({ ...base, given: "Алматы", correct: "Астана" }), []);
});

test("a card to repeat comes back a few cards later, a known one leaves", () => {
  let round = startRound(cards("a", "b", "c", "d", "e", "f"), new Set(["b"]));
  assert.deepEqual(round, { queue: ["a", "c", "d", "e", "f"], hard: [], total: 6 });
  round = gradeCard(round, false);
  assert.deepEqual(round.queue, ["c", "d", "e", "f", "a"]);
  round = gradeCard(round, true);
  assert.deepEqual(round.queue, ["d", "e", "f", "a"]);
  round = gradeCard(gradeCard(gradeCard(round, true), true), true);
  // The last one comes back at once, and is counted as hard only once.
  round = gradeCard(round, false);
  assert.deepEqual(round, { queue: ["a"], hard: ["a"], total: 6 });
  round = gradeCard(round, true);
  assert.deepEqual(round.queue, []);
  assert.deepEqual(hardRound(round), { queue: ["a"], hard: [], total: 1 });
  assert.deepEqual(gradeCard({ queue: [], hard: [], total: 0 }, false), { queue: [], hard: [], total: 0 });
});

test("known cards are kept per student, and damaged or blocked storage is harmless", () => {
  const store = new Map();
  globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) } };
  saveKnown("s1", new Set(["a:q1", "a:q2"]));
  assert.deepEqual([...readKnown("s1")], ["a:q1", "a:q2"]);
  assert.equal(readKnown("s2").size, 0);
  for (const broken of ["{", "null", "5", '{"a":1}', '"a"']) { store.set("mugalim_cards:s1", broken); assert.equal(readKnown("s1").size, 0, broken); }
  store.set("mugalim_cards:s1", '["a:q1",null,7,{}]');
  assert.deepEqual([...readKnown("s1")], ["a:q1"]);
  saveKnown("s1", new Set(Array.from({ length: 2500 }, (_, i) => `c${i}`)));
  assert.equal(readKnown("s1").size, 2000);
  assert.ok(readKnown("s1").has("c2499"));
  saveKnown("s1", new Set());
  assert.equal(store.size, 0);
  globalThis.window = { get localStorage() { throw new Error("blocked"); } };
  saveKnown("s1", new Set(["a"]));
  assert.equal(readKnown("s1").size, 0);
  delete globalThis.window;
});
