import assert from "node:assert/strict";
import test from "node:test";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

test("the limit of leaving the page reads right in Kazakh with every number offered", () => {
  assert.deepEqual([2, 3, 4].map(dictionaries.kk.testPage.leaveAfter), ["2 рет шыққаннан кейін", "3 рет шыққаннан кейін", "4 рет шыққаннан кейін"]);
});

test("teachers are not told about database migrations", () => {
  for (const [locale, t] of Object.entries(dictionaries)) {
    for (const text of [t.testPage.classesUnavailable, ...Object.values(t.serverErrors)]) assert.doesNotMatch(text, /supabase|migrat|миграц/i, locale);
  }
});
