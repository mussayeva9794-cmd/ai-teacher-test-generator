import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isKazakhTest, kazakhLetters, letterRange } from "../lib/kazakh-keys.ts";
import { writtenVariant } from "../lib/written-work.ts";
import { studentVariant } from "../lib/assessment.ts";

const texts = (...questions) => ({ instructions: "", questions: questions.map(question => ({ question })) });
const field = (value, selectionStart = value.length, selectionEnd = selectionStart, maxLength = -1) => ({ value, selectionStart, selectionEnd, maxLength });

test("the nine letters are Cyrillic, in both cases", () => {
  const codes = letters => letters.map(letter => letter.codePointAt(0).toString(16));
  assert.deepEqual(codes(kazakhLetters(false)), ["4d9", "493", "49b", "4a3", "4e9", "4b1", "4af", "4bb", "456"]);
  assert.deepEqual(codes(kazakhLetters(true)), ["4d8", "492", "49a", "4a2", "4e8", "4b0", "4ae", "4ba", "406"]);
});

test("the language of the test decides, even when a question has none of the letters", () => {
  assert.equal(isKazakhTest("kazakh", texts("Абай Құнанбайұлы кім?")), true);
  assert.equal(isKazakhTest("kazakh", texts("Отан деген не?")), true);
  assert.equal(isKazakhTest("kazakh", texts()), true);
});

test("Kazakh texts are recognised without the language, over the whole test", () => {
  assert.equal(isKazakhTest(undefined, texts("Отан деген не?", "Қазақстанның астанасы қай қала?", "$x_1$ мәнін табыңыз")), true);
  for (const kind of ["dictation", "words", "copy"]) {
    assert.equal(isKazakhTest(undefined, studentVariant(writtenVariant(kind, "kazakh", "Диктант", "Күз келді."))), true, kind);
  }
});

test("Russian and English tests stay without the keys, also when they quote Kazakh words", () => {
  assert.equal(isKazakhTest("russian", texts("Столица Казахстана?", "Кто такой Абай Құнанбайұлы?")), false);
  assert.equal(isKazakhTest("russian", texts("Переведите «әке»")), false);
  assert.equal(isKazakhTest("english", texts("What does the word «қала» mean?")), false);
  assert.equal(isKazakhTest(undefined, texts("Столица Казахстана?")), false);
  assert.equal(isKazakhTest(undefined, texts()), false);
});

test("a letter goes to the cursor, over the selection, or to the end of an unused field", () => {
  assert.deepEqual(letterRange(field("аза", 0), true), [0, 0]);
  assert.deepEqual(letterRange(field("казахша", 0, 1), true), [0, 1]);
  assert.deepEqual(letterRange(field("аза", 0), false), [3, 3]);
});

test("a full field takes a letter only in place of a selection", () => {
  assert.deepEqual(letterRange(field("аб", 2, 2, 3), true), [2, 2]);
  assert.equal(letterRange(field("абв", 1, 1, 3), true), null);
  assert.deepEqual(letterRange(field("абв", 1, 2, 3), true), [1, 2]);
});

test("the student page gets the language of the test from the server", () => {
  const route = readFileSync(new URL("../app/api/share/[token]/route.ts", import.meta.url), "utf8");
  assert.match(route, /topic: test\.topic, language: test\.language,/);
});
