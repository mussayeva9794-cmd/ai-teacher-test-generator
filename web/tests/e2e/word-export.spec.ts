import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { paragraphs, readZip } from "../docx-reader.mjs";

// "Download for Word" on the print page against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
// A chunk that fails to load must fail in the page, not come from the offline cache.
// Headless Chromium replaces a Kazakh file name with "download" when the system has no UTF-8 locale.
test.use({ serviceWorkers: "block", launchOptions: { env: { ...process.env, LC_ALL: "C.UTF-8" } } });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "", correct_answer: "" };
const variant = (letter: string) => ({
  title: "", instructions: "Өз бетіңізше орындаңыз.",
  questions: [
    { ...base, id: `${letter}1`, type: "multiple_choice", question: `${letter}: $\\frac{1}{2}+\\frac{1}{2}$ неге тең?`, options: ["1", "2 < 3"], correct_answer: "1" },
    { ...base, id: `${letter}2`, type: "matching", question: "Сәйкестендіріңіз", pairs: [{ left: "Қазақстан", right: "Астана" }, { left: "Өзбекстан", right: "Ташкент" }] },
    { ...base, id: `${letter}3`, type: "ordering", question: "Ретімен қойыңыз", items: ["бір", "екі", "үш"] },
    { ...base, id: `${letter}4`, type: "true_false", question: "Жер айналады", options: ["Дұрыс", "Бұрыс"], correct_answer: "Дұрыс" },
    { ...base, id: `${letter}5`, type: "problem", question: "v = {v} м/с, t = 2 с. $s$ неге тең?", variables: [{ name: "v", min: 2, max: 90 }], formula: "v*2", unit: "м" },
    { ...base, id: `${letter}6`, type: "short_answer", question: "Неліктен? $x=1\\quad x=2$", correct_answer: `Жасырын жауап ${letter}` },
  ],
  assessment: { kind: "sor", rows: [{ task: 1, criterion: "Бөлшектерді қосады", descriptor: "Қосындыны табады", points: 2 }] },
});

async function openPrint(page: Page) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: {
    id: "t1", owner_id: teacher.id, title: "Бөлшектер: 5-сынып", topic: "", language: "kazakh", grade_level: "5", status: "draft", created_at: "2026-10-20T10:00:00Z",
    variants: { "Variant A": variant("A"), "Variant B": variant("B") },
  } } }));
  await page.goto("/tests/t1/print");
  await expect(page.locator(".print-sheet").first()).toBeVisible();
  return page.getByRole("button", { name: "Скачать для Word" });
}

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Скачать для Word" }).click()]);
  const files = readZip(readFileSync(await file.path()));
  return { name: file.suggestedFilename(), xml: files["word/document.xml"], texts: paragraphs(files["word/document.xml"]) };
}

const squeeze = (text: string) => text.replace(/[\s_\u200B\u2061]/g, "");

test("the Word file has what the page shows: chosen variants, formulas and the key", async ({ page }) => {
  await openPrint(page);
  await page.getByLabel("Вариант B").check();
  const { name, xml, texts } = await download(page);
  expect(name).toBe("Бөлшектер 5-сынып (Жауаптар).docx");
  expect(texts).toContain("A нұсқасы");
  expect(texts).toContain("B нұсқасы");
  // The browser's own parsers: the XML is well formed and the formula is Word's.
  expect(await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, "application/xml");
    return [doc.querySelectorAll("parsererror").length, doc.getElementsByTagName("m:f").length];
  }, xml)).toEqual([0, 4]);
  expect(xml).not.toContain("\\frac");
  expect(texts).toContain("6. Неліктен? x=1\u2003x=2");

  // Everything printed is in the file: hints, options, drawn numbers, key and rubric.
  const inFile = squeeze(texts.join(""));
  const printed = await page.locator(".print-sheet").locator("h1, h2, .eyebrow, .print-fields span, .print-instructions, .print-hint, .print-options li, .print-order li, .print-tf span, .print-match li, .print-key-block > ol > li, .print-rubric caption, .print-rubric th, .print-rubric td").allTextContents();
  expect(printed.length).toBeGreaterThan(60);
  for (const text of printed) expect(inFile).toContain(squeeze(text));
  for (const text of await page.locator(".print-question").filter({ hasNot: page.locator(".katex") }).allTextContents()) expect(inFile).toContain(squeeze(text));
  expect(xml.split('w:val="WritingLine"').length - 1).toBe(await page.locator(".print-lines i").count());
  const numbers = (await page.locator(".print-question").filter({ hasText: "м/с" }).allTextContents()).map(text => text.match(/v = (\d+)/)![1]);
  for (const number of numbers) expect(texts.some(text => text.includes(`v = ${number} м/с`))).toBe(true);
});

test("without the key the file has no answers, and only the chosen variant", async ({ page }) => {
  await openPrint(page);
  expect((await download(page)).texts.join("\n")).toContain("Жасырын жауап A");
  await page.getByLabel("Добавить лист ответов для учителя").uncheck();
  const { name, xml } = await download(page);
  expect(name).toBe("Бөлшектер 5-сынып.docx");
  for (const hidden of ["Жасырын жауап", "Жауаптар", "Бөлшектерді қосады", "B нұсқасы"]) expect(xml).not.toContain(hidden);
});

test("nothing chosen disables the button, and it is not printed", async ({ page }) => {
  const button = await openPrint(page);
  await page.getByLabel("Вариант A").uncheck();
  await expect(button).toBeDisabled();
  await page.getByLabel("Вариант A").check();
  await expect(button).toBeEnabled();
  await page.emulateMedia({ media: "print" });
  await expect(button).toBeHidden();
});

test("a failed download is explained on a phone and works on the next try", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const button = await openPrint(page);
  for (const inside of await page.locator(".no-print .panel .btn").all()) {
    const box = (await inside.boundingBox())!;
    expect(box.x >= 0 && box.x + box.width <= 320).toBe(true);
  }
  await page.waitForLoadState("networkidle");
  await page.route("**/_next/static/**", route => route.abort());
  await button.click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось создать файл для Word." })).toBeVisible();
  await expect(button).toBeEnabled();
  await page.unroute("**/_next/static/**");
  expect((await download(page)).texts).toContain("A нұсқасы");
  await expect(page.getByText("Не удалось создать файл для Word.")).toHaveCount(0);
});
