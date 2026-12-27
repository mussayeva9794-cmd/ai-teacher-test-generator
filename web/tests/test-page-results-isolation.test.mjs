import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const { ru } = await import("../lib/i18n/dictionaries/ru.ts");

const page = await readFile(new URL("../app/tests/[id]/page.tsx", import.meta.url), "utf8");

test("results API failure does not block loading the teacher test and share links", () => {
  const refreshMatch = page.match(/async function refresh\(\) \{([\s\S]*?)\n  \}\n  useEffect/);
  assert.ok(refreshMatch, "refresh function should be present");
  const refresh = refreshMatch[1];
  const primaryRequests = refresh.match(/Promise\.all\(\[([\s\S]*?)\]\)/);
  assert.ok(primaryRequests, "test and share requests should load together");
  assert.match(primaryRequests[1], /\/api\/tests\/\$\{id\}/);
  assert.match(primaryRequests[1], /\/api\/tests\/\$\{id\}\/share/);
  assert.doesNotMatch(primaryRequests[1], /\/attempts\?/);
  assert.ok(refresh.indexOf("setTest(testResult.test)") < refresh.indexOf("const attemptResult = await api"));
  assert.match(refresh, /catch \(cause\) \{\s*setResultsError\(/);
});

test("refresh and polling failures are displayed in the results tab, failures of pressed buttons in the page notice", () => {
  assert.match(page, /\.catch\(cause => setResultsError\(/);
  assert.match(page, /catch \(cause\) \{\s*setResultsError\(err\(cause, p\.resultsFailed\)\)/);
  for (const text of ["exportFailed", "suggestFailed", "analyticsFailed"]) assert.match(page, new RegExp(`catch \\(cause\\) \\{ setError\\(err\\(cause, p\\.${text}\\)\\)`));
  assert.match(page, /\{tab === "results" && <div className="stack">\{resultsError && <div className="error" role="alert">/);
  assert.match(page, /\{p\.resultsStale\}/);
  assert.match(ru.testPage.resultsStale, /^Показанные ниже данные могут быть устаревшими/);
  assert.match(page, /disabled=\{!attempts\.length \|\| exporting \|\| Boolean\(resultsError\)\}/);
  assert.match(page, /resultsError \? p\.noFreshData/);
  assert.equal(ru.testPage.noFreshData, "Нет актуальных данных, так как обновление завершилось ошибкой.");
});
