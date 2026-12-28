import { expect, test, type Page } from "@playwright/test";

// Working on mistakes in the answer review, against mocked APIs
// (same placeholder build as student-answers.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const user = { id: "student-1", aud: "authenticated", role: "authenticated", email: "student@example.com", app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик" }, created_at: "2026-10-01T00:00:00Z" };
const norms = { five: { spelling: 0, punctuation: 0, total: 0 }, four: { spelling: 2, punctuation: 4, total: 4 }, three: { spelling: 4, punctuation: 7, total: 8 } };
const item = (id: string, question: string, given: string, correct: string, score: number | null, more = {}) => ({ id, question, given, correct, score, explanation: "", checked: false, ...more });
const right = item("q1", "Сколько будет 2 + 2?", "4", "4", 1, { explanation: "Два и ещё два." });
const pending = item("q4", "Столица Казахстана?", "Алматы", "Астана", null);
const items = [
  right,
  item("q2", "Найдите путь $s = v t$.", "90", "96 м", 0, { explanation: "Билет стоит $5, а книга $10." }),
  item("q3", "Сопоставьте дроби", "1/2 → 0,5; 1/4 → 0,33; 1/3 → 0,25", "1/2 → 0,5; 1/4 → 0,25; 1/3 → 0,33", 1 / 3),
  pending,
  item("q5", "Отметьте простые числа", "", "2; 3; 5", 0),
  item("q6", "Напишите текст под диктовку учителя.", "Сабака бежит.", "Собака бежит.", 0.75, { dictation: { mode: "dictation", reference: "Собака бежит.", norms, grade: 4, spelling: 1, punctuation: 0 } }),
];

async function openReview(page: Page, review: unknown[]) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route(url => url.pathname === "/api/share/review-token", route => route.fulfill({ json: { submitted: true, percentage: null, review } }));
  await page.goto("/s/review-token");
  await expect(page.getByRole("heading", { name: "Разбор ответов" })).toBeVisible();
}

test("a student goes through the mistakes and opens each answer on their own", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openReview(page, items);
  const cards = page.locator(".review-item");
  const all = page.getByRole("button", { name: "Все вопросы" });
  const mistakes = page.getByRole("button", { name: "Мои ошибки (4)" });
  const show = page.getByRole("button", { name: "Показать ответ" });
  // At first everything is open, as it always was.
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(6);
  await expect(page.getByText("96 м")).toBeVisible();
  await expect(page.locator(".dict-err")).toHaveCount(1);
  await expect(show).toHaveCount(0);
  const before = await cards.allInnerTexts();

  await mistakes.click();
  await expect(mistakes).toHaveAttribute("aria-pressed", "true");
  await expect(cards.locator(".eyebrow")).toHaveText(["Вопрос 2 из 6", "Вопрос 3 из 6", "Вопрос 5 из 6", "Вопрос 6 из 6"]);
  await expect(show).toHaveCount(4);
  // The student's own answers stay; nothing gives the right ones away.
  for (const given of ["90", "1/2 → 0,5; 1/4 → 0,33; 1/3 → 0,25", "нет ответа", "Сабака бежит."]) await expect(page.getByText(given)).toBeVisible();
  for (const secret of ["96 м", "Правильный ответ", "Билет стоит", "2; 3; 5", "Собака"]) await expect(page.getByText(secret)).toHaveCount(0);
  await expect(page.locator(".dict-err")).toHaveCount(0);

  // The keyboard opens one answer and stays on its button.
  await show.first().focus();
  await page.keyboard.press("Enter");
  const hide = page.getByRole("button", { name: "Скрыть ответ" });
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  await expect(hide).toHaveAccessibleDescription("Вопрос 2 из 6");
  await expect(page.getByText("96 м")).toBeVisible();
  await expect(page.getByText("Билет стоит $5, а книга $10.", { exact: true })).toBeVisible();
  await expect(show).toHaveCount(3);
  await show.last().click();
  await expect(page.locator(".dict-err ins")).toHaveText("Собака");

  for (const button of await page.locator(".answer-review button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

  await all.click();
  expect(await cards.allInnerTexts()).toEqual(before);
  // Coming back is a new try: the answers are closed again.
  await mistakes.click();
  await expect(show).toHaveCount(4);
});

test("without mistakes there is nothing to choose", async ({ page }) => {
  await openReview(page, [right]);
  await expect(page.getByText("Ошибок нет. Отличная работа!")).toBeVisible();
  await expect(page.locator(".answer-review button")).toHaveCount(0);
});

test("while the teacher is still checking, the review says nothing about mistakes", async ({ page }) => {
  await openReview(page, [right, pending]);
  await expect(page.locator(".review-item")).toHaveCount(2);
  await expect(page.locator(".answer-review button")).toHaveCount(0);
  await expect(page.getByText("Ошибок нет")).toHaveCount(0);
});
