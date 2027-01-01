import test from "node:test";
import assert from "node:assert/strict";
import { isAnswered, leftToCheck, questionMap } from "../lib/question-map.ts";

const list = (...types) => types.map((type, i) => ({ id: `q${i + 1}`, type }));
const numbers = (items) => items.map(({ number }) => number);

test("the map keeps the order the student sees and knows the state of each question", () => {
  const shuffled = [{ id: "b", type: "short_answer" }, { id: "c", type: "multiple_choice" }, { id: "a", type: "matching" }];
  assert.deepEqual(questionMap(shuffled, { a: { left: "right" }, b: "" }, ["c", "a", "gone"]), [
    { id: "b", number: 1, answered: false, marked: false },
    { id: "c", number: 2, answered: false, marked: true },
    { id: "a", number: 3, answered: true, marked: true },
  ]);
});

test("an answer with nothing in it is empty: erased text, spaces, all ticks removed, no pair chosen", () => {
  for (const answer of [undefined, null, "", " ", "\n\t ", [], [""], {}, { left: "" }, { left: "", right: " " }]) assert.equal(isAnswered(answer), false, JSON.stringify(answer));
});

test("any content is an answer, also a partly filled matching question", () => {
  for (const answer of ["да", " да ", "0", 0, false, ["a"], { left: "b" }, { left: "", right: "b" }]) assert.equal(isAnswered(answer), true, JSON.stringify(answer));
});

test("one question or only written works need no map", () => {
  const size = (...types) => questionMap(list(...types), {}, ["q1"]).length;
  assert.equal(size(), 0);
  assert.equal(size("short_answer"), 0);
  assert.equal(size("dictation"), 0);
  assert.equal(size("essay", "dictation"), 0);
  assert.equal(size("essay", "short_answer"), 2);
});

test("before sending, the empty and the marked questions are listed; one can be in both lists", () => {
  const items = questionMap(list(...Array(5).fill("short_answer")), { q1: "да", q3: "да", q4: "да" }, ["q5", "q3"]);
  const left = leftToCheck(items);
  assert.deepEqual(numbers(left.empty), [2, 5]);
  assert.deepEqual(numbers(left.marked), [3, 5]);
  assert.deepEqual(leftToCheck(questionMap(list("short_answer", "short_answer"), { q1: "а", q2: "б" }, [])), { empty: [], marked: [] });
});
