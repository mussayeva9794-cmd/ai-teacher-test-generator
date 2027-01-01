import test from "node:test";
import assert from "node:assert/strict";
import { applyTextSize, parseTextSize, readTextSize, saveTextSize, TEXT_SIZE_KEY, TEXT_SIZES } from "../lib/text-size.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

function withWindow(localStorage, run) {
  const before = globalThis.window;
  globalThis.window = localStorage === "blocked" ? { get localStorage() { throw new Error("SecurityError"); } } : { localStorage };
  try { run(); } finally { globalThis.window = before; }
}

test("only the three known sizes are read; anything else is the normal size", () => {
  assert.deepEqual(TEXT_SIZES.map(parseTextSize), ["normal", "large", "xlarge"]);
  for (const value of [null, undefined, "", "XLARGE", "150%", 2, {}]) assert.equal(parseTextSize(value), "normal");
});

test("the choice is stored, and the normal size leaves nothing behind", () => {
  const items = new Map();
  withWindow({ getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) }, () => {
    assert.equal(readTextSize(), "normal");
    saveTextSize("xlarge");
    assert.deepEqual([...items], [[TEXT_SIZE_KEY, "xlarge"]]);
    assert.equal(readTextSize(), "xlarge");
    saveTextSize("normal");
    assert.equal(items.size, 0);
  });
});

test("a blocked storage is not an error", () => withWindow("blocked", () => {
  saveTextSize("large");
  saveTextSize("normal");
  assert.equal(readTextSize(), "normal");
}));

test("the normal size leaves no mark on the page", () => {
  const before = globalThis.document;
  globalThis.document = { documentElement: { dataset: {} } };
  try {
    applyTextSize("large");
    assert.deepEqual(document.documentElement.dataset, { textSize: "large" });
    applyTextSize("normal");
    assert.deepEqual(document.documentElement.dataset, {});
  } finally { globalThis.document = before; }
});

test("every size has its own name in every language", () => {
  for (const [locale, { student }] of Object.entries(dictionaries)) {
    assert.equal(new Set(TEXT_SIZES.map(size => student.textSizes[size])).size, 3, locale);
    assert.ok(student.textSize, locale);
  }
});
