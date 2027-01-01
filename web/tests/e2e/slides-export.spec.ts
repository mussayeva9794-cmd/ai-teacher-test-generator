import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readZip } from "../docx-reader.mjs";

// "Download for PowerPoint" on the print page against mocked APIs (placeholder e2e build).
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
    { ...base, id: `${letter}1`, type: "multiple_choice", question: `${letter}: $\\frac{1}{2}+\\frac{1}{2}$ неге тең?`, options: ["1", "2 < 3"], correct_answer: "1", explanation: "Жасырын түсіндірме" },
    { ...base, id: `${letter}2`, type: "problem", question: "v = {v} м/с, t = 2 с. $\\vec{s}\\in\\mathbb{R}$ неге тең?", variables: [{ name: "v", min: 2, max: 90 }], formula: "v*2", unit: "м" },
    { ...base, id: `${letter}3`, type: "short_answer", question: "Неліктен? $\\sqrt{2}x\\in\\mathbb{R}$, $\\forall x\\geq 0:\\ \\sqrt{x}^2=x$, ${x^2}^3\\in\\mathbb{R}$, $\\log_2 8\\in\\mathbb{N}$", correct_answer: `Жасырын жауап ${letter}` },
  ],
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
  return page.getByRole("button", { name: "Скачать для PowerPoint" });
}

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Скачать для PowerPoint" }).click()]);
  const files = readZip(readFileSync(await file.path()));
  // The browser's own parser reads every part.
  const slides = await page.evaluate(parts => parts.map(([name, xml]) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error(name);
    return [...doc.getElementsByTagName("a:p")].map(p => p.textContent!);
  }), Object.entries(files).filter(([name]) => /slides\/slide\d+\.xml$/.test(name)));
  return { name: file.suggestedFilename(), all: Object.values(files).join("\n"), slides };
}

test("with the key every question is followed by its answer, with the numbers of the printed sheet", async ({ page }) => {
  await openPrint(page);
  const { name, all, slides } = await download(page);
  expect(name).toBe("Бөлшектер 5-сынып (Жауаптар).pptx");
  expect(slides).toHaveLength(7);
  expect(slides[0]).toEqual(["Бөлшектер: 5-сынып", "A нұсқасы", "5", "Өз бетіңізше орындаңыз."]);
  expect(slides[1]).toEqual(["1-сұрақ", "A: 1/2+1/2 неге тең?", "A) 1", "B) 2 < 3"]);
  expect(slides[2]).toEqual(["1-сұрақтың жауабы", "A: 1/2+1/2 неге тең?", "A) 1", "B) 2 < 3", "Дұрыс жауап: A) 1", "Жасырын түсіндірме"]);
  const v = (await page.locator(".print-question").filter({ hasText: "м/с" }).textContent())!.match(/v = (\d+)/)![1];
  expect(slides[3][1]).toBe(`v = ${v} м/с, t = 2 с. s\u20D7∈ℝ неге тең?`);
  expect(slides[4]).toContain(`Дұрыс жауап: ${Number(v) * 2} м`);
  // The same conversion as in the unit tests, here with a real DOMParser.
  expect(slides[5][1]).toBe("Неліктен? (√2)x∈ℝ, ∀x≥0: (√x)²=x, (x²)³∈ℝ, log₂8∈ℕ");
  expect(slides[6]).toContain("Дұрыс жауап: Жасырын жауап A");
  expect(all).not.toMatch(/\\[a-z]/);
});

test("without the key the file has no answers; several variants go one after another", async ({ page }) => {
  await openPrint(page);
  const hint = page.getByText("снимите отметку «Добавить лист ответов для учителя»");
  await expect(hint).toBeVisible();
  await page.getByLabel("Добавить лист ответов для учителя").uncheck();
  await expect(hint).toHaveCount(0);
  await page.getByLabel("Вариант B").check();
  const { name, all, slides } = await download(page);
  expect(name).toBe("Бөлшектер 5-сынып.pptx");
  expect(slides).toHaveLength(8);
  expect(slides[4][1]).toBe("B нұсқасы");
  for (const hidden of ["Жасырын", "Дұрыс жауап", "жауабы"]) expect(all).not.toContain(hidden);
});

test("a failed download is explained on a phone and works on the next try", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const button = await openPrint(page);
  const box = (await button.boundingBox())!;
  expect(box.x >= 0 && box.x + box.width <= 320).toBe(true);
  await page.waitForLoadState("networkidle");
  await page.route("**/_next/static/**", route => route.abort());
  await button.click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось создать файл для PowerPoint." })).toBeVisible();
  await page.unroute("**/_next/static/**");
  expect((await download(page)).slides).toHaveLength(7);
  await expect(page.getByText("Не удалось создать файл для PowerPoint.")).toHaveCount(0);
  await page.getByLabel("Вариант A").uncheck();
  await expect(button).toBeDisabled();
});
