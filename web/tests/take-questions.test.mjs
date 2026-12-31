import test from "node:test";
import assert from "node:assert/strict";
import { isValidVariant } from "../lib/assessment.ts";
import { questionDifficulty } from "../lib/question-difficulty.ts";
import { copyTaken, sourceQuestions, sourceTests, toggleTaken } from "../lib/take-questions.ts";
import { writtenKindLabel, WRITTEN_KINDS } from "../lib/written-work.ts";

const base = { explanation: "Why", skill_tag: "s", correct_answer: "" };
const choice = (id, question, extra = {}) => ({ ...base, id, type: "multiple_choice", question, options: ["yes", "no"], correct_answer: "yes", ...extra });
const problem = { ...base, id: "p", type: "problem", question: "v = {v}. Twice?", formula: "v*2", unit: "m", tolerance: 2, answer_kind: "number", variables: [{ name: "v", min: 2, max: 9, step: 1 }] };
const dictation = { ...base, id: "d", type: "dictation", dictation_mode: "dictation", question: "Write", correct_answer: "The cat sleeps." };
const variant = (questions, extra = {}) => ({ title: "T", instructions: "", questions, ...extra });
const row = (id, language = "russian", topic = "Дроби") => ({ id, language, topic, title: id });
let count = 0;
const newId = prefix => `${prefix}-${++count}`;
const take = (variants, target) => copyTaken(sourceQuestions({ id: "s", variants }).flatMap(({ items }) => items), target, newId);
const four = first => ({ "Variant A": first, "Variant B": first, "Variant C": first, "Variant D": first });

test("the list leaves out this test and written works and starts with the language of this test", () => {
  const written = ["russian", "kazakh", "english"].flatMap(language => WRITTEN_KINDS.map(kind => row(`${language}-${kind}`, language, writtenKindLabel(kind, language))));
  const tests = [row("kk1", "kazakh"), row("ru1"), row("me"), ...written, row("en1", "english"), row("ru2", "russian", "Диктант и правила")];
  assert.deepEqual(sourceTests(tests, { id: "me", language: "russian" }).map(({ id }) => id), ["ru1", "ru2", "kk1", "en1"]);
  assert.deepEqual(sourceTests([row("me")], { id: "me", language: "russian" }), []);
});

test("each variant offers every task once; written questions and empty variants are left out", () => {
  const groups = sourceQuestions({ id: "s", variants: {
    "Variant A": variant([choice("1", "One"), choice("2", "One", { options: ["no", "yes"] }), dictation, problem]),
    "Variant B": variant([dictation]),
    "Variant C": variant([choice("1", " One "), choice("2", "One", { correct_answer: "no" })]),
  } });
  assert.deepEqual(groups.map(({ variant: name, items }) => [name, items.length]), [["Variant A", 2], ["Variant C", 2]]);
  assert.equal(groups[0].items[0].key, groups[1].items[0].key, "the same task in two variants is one tick");
  assert.notEqual(groups[1].items[0].key, groups[1].items[1].key, "another right answer is another task");
});

test("ticks keep the order of the test and those from other tests", () => {
  const items = ["a", "b", "c"].map(key => ({ key, from: "s" })), other = { key: "x", from: "o" };
  const [a, b, c] = items, keys = list => list.map(({ key }) => key).join("");
  const two = toggleTaken(toggleTaken([other], items, c), items, a);
  assert.equal(keys(two), "xac");
  assert.equal(keys(toggleTaken(two, items, a)), "xc");
  assert.equal(keys(toggleTaken(two, items, b)), "xabc");
});

test("the copy taken is the one ticked on screen, not the same task in another variant", () => {
  const groups = sourceQuestions({ id: "s", variants: {
    "Variant A": variant([choice("1", "One", { explanation: "A" }), choice("2", "Two")]),
    "Variant C": variant([choice("1", "One", { explanation: "C", options: ["no", "yes"] })]),
  } });
  const all = groups.flatMap(({ items }) => items), [[one, two], [hard]] = groups.map(({ items }) => items);
  assert.equal(one.key, hard.key);
  const taken = toggleTaken([], all, one);
  assert.equal(taken[0], one);
  assert.equal(toggleTaken(taken, all, two)[0], one, "another tick does not swap it");
  assert.equal(toggleTaken([], all, hard)[0], hard);
  assert.deepEqual(toggleTaken(taken, all, hard), [], "the shared tick can be taken off in either variant");
});

test("ticking in one test leaves the same task taken from another test as it is", () => {
  const [mine] = sourceQuestions({ id: "first", variants: { "Variant A": variant([choice("1", "One", { explanation: "First" })]) } })[0].items;
  const items = sourceQuestions({ id: "second", variants: { "Variant A": variant([choice("1", "One"), choice("2", "Two")]) } })[0].items;
  const taken = toggleTaken([mine], items, items[1]);
  assert.equal(taken[0], mine);
  assert.equal(taken[1], items[1]);
  assert.deepEqual(toggleTaken(taken, items, items[0]), [items[1]]);
});

test("a copy is independent, keeps formula and variables, and drops the reference to the old material", () => {
  const source = { "Variant A": variant([problem, choice("q", "One", { source_reference: "p. 12", bloom_level: "knowledge" })], { sources: [{ label: "Book" }], source_text: "x" }) };
  const [first, second] = take(source, four(variant([choice("q", "Old")])));
  assert.deepEqual({ ...first, id: "p" }, problem);
  assert.deepEqual({ ...second, id: "q" }, choice("q", "One", { bloom_level: "knowledge" }));
  assert.ok(!("source_reference" in second));
  first.variables[0].max = 100; second.options.push("maybe");
  assert.equal(source["Variant A"].questions[0].variables[0].max, 9);
  assert.equal(source["Variant A"].questions[1].options.length, 2);
  assert.equal(isValidVariant(variant([choice("q", "Old"), first, second])), true, "ids do not clash");
});

test("the difficulty is kept in the id where only the id tells it, as in a duplicated question", () => {
  const one = { "Variant A": variant([choice("medium-1", "Old")]) };
  const source = { "Variant A": variant([choice("q1", "E")]), "Variant B": variant([choice("q1", "M")]), "Variant C": variant([choice("q1", "H")]), "Variant D": variant([choice("mixed-3", "X")]) };
  assert.deepEqual(take(source, one).map(({ id }) => questionDifficulty(one, "Variant A", id)), ["easy", "medium", "hard", "hard"]);
  assert.ok(take(source, four(one["Variant A"])).every(({ id }) => /^manual-\d+$/.test(id)));
});
