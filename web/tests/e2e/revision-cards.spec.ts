import { expect, test, type Page } from "@playwright/test";

// Revision cards opened from "My tests", against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const shots = process.env.CARDS_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, animations: "disabled" }); };
const work = (id: string, title: string, href: string | null = `/s/${id}`) => ({ id, title, topic: "Математика", submitted_at: "2026-10-01T10:00:00Z", score: { state: "shown", percentage: 60 }, href, review: Boolean(href) });
const item = (id: string, question: string, given: string, correct: string, score: number, more = {}) => ({ id, question, given, correct, score, explanation: "", checked: false, ...more });
const attempts = [work("w1", "Дроби и проценты"), work("w2", "Движение"), work("w3", "Закрытый", null)];
const reviews: Record<string, unknown> = {
  w1: { submitted: true, percentage: 60, review: [
    item("q1", "Сколько будет 2 + 2?", "4", "4", 1, { explanation: "Два и ещё два." }),
    item("q2", "Какая дробь равна $\\frac{1}{2}$?", "$\\frac{2}{3}$", "$\\frac{2}{4}$", 0, { explanation: "Числитель и знаменатель умножили на 2." }),
    item("q3", "Число 7 простое.", "Неверно", "Верно", 0),
  ] },
  w2: { submitted: true, percentage: 60, review: [item("q1", "Найдите путь $s = v t$.", "", "96 м", 0, { typed: true })] },
};

async function openMy(page: Page, userId = "student-1", replies = reviews, start = "/my") {
  const user = { id: userId, aud: "authenticated", role: "authenticated", email: "s@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  const requests: string[] = [];
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route("**/api/my/attempts", route => route.fulfill({ json: { attempts } }));
  await page.route("**/api/share/**", route => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    const reply = replies[new URL(route.request().url()).pathname.split("/").pop()!];
    return reply ? route.fulfill({ json: reply }) : route.fulfill({ status: 503, json: { error: "Could not load your draft." } });
  });
  await page.goto(start);
  return requests;
}

const heading = (page: Page) => page.locator(".revision article h2");
const show = (page: Page) => page.getByRole("button", { name: "Показать ответ" });
const know = (page: Page) => page.getByRole("button", { name: "Знаю", exact: true });
const again = (page: Page) => page.getByRole("button", { name: "Повторить ещё" });

for (const width of [360, 375, 1280]) test(`a student goes through the cards to the summary (${width}px)`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  const requests = await openMy(page);
  const entry = page.getByRole("link", { name: /Повторить по карточкам/ });
  await expect(entry).toBeVisible();
  // Nothing is opened until the student asks for the cards.
  expect(requests).toEqual([]);
  await shot(page, `my-${width}`);
  await entry.click();
  await expect(page).toHaveURL(/\/my\/cards$/);
  const left = page.locator(".revision").getByRole("status");
  await expect(left).toHaveText("Осталось 3 из 3");
  expect(requests.sort()).toEqual(["GET /api/share/w1", "GET /api/share/w2"]);
  await expect(heading(page)).toContainText("Какая дробь равна");
  await expect(heading(page).locator(".katex")).toHaveCount(1);
  await expect(page.getByText("В тесте здесь были варианты ответа")).toBeVisible();
  for (const secret of ["Правильный ответ", "Ваш ответ", "Числитель"]) await expect(page.getByText(secret)).toHaveCount(0);
  await shot(page, `front-${width}`);

  // By keyboard: focus goes to the answer, then to the next question.
  await show(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".revision .review-item")).toBeFocused();
  await expect(page.locator(".revision .review-item")).toContainText("Числитель и знаменатель умножили на 2.");
  await expect(page.getByText("В тесте здесь были варианты ответа")).toHaveCount(0);
  await shot(page, `answer-${width}`);
  await page.keyboard.press("Tab");
  await expect(again(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page)).toHaveText("Число 7 простое.");
  await expect(heading(page)).toBeFocused();
  await expect(page.locator(".revision article li")).toHaveText(["Верно", "Неверно"]);
  await expect(left).toHaveText("Осталось 3 из 3");

  await show(page).click(); await know(page).click();
  await expect(left).toHaveText("Осталось 2 из 3");
  await expect(heading(page)).toContainText("Найдите путь");
  await show(page).click();
  await expect(page.getByText("нет ответа")).toBeVisible();
  await know(page).click();
  await expect(left).toHaveText("Осталась 1 из 3");
  // The card sent back is here again, closed.
  await expect(heading(page)).toContainText("Какая дробь равна");
  await expect(page.getByText("Числитель")).toHaveCount(0);
  await show(page).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  for (const button of await page.locator(".revision button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await know(page).click();
  const done = page.getByRole("heading", { name: "Все карточки пройдены" });
  await expect(done).toBeFocused();
  await expect(page.getByText("1 карточка далась не с первого раза.")).toBeVisible();
  await shot(page, `summary-${width}`);

  await page.getByRole("button", { name: "Пройти трудные ещё раз" }).click();
  await expect(left).toHaveText("Осталась 1 из 1");
  await expect(heading(page)).toContainText("Какая дробь равна");
  await show(page).click(); await know(page).click();
  await expect(done).toBeVisible();
  await expect(page.getByRole("button", { name: "Пройти трудные ещё раз" })).toHaveCount(0);
});

test("what is known stays on the device without questions or answers, for this student only", async ({ page }) => {
  await openMy(page, "student-1", reviews, "/my/cards");
  await show(page).click(); await know(page).click();
  await expect(page.getByText("Осталось 2 из 3")).toBeVisible();
  const stored = await page.evaluate(() => Object.entries(window.localStorage).filter(([key]) => !key.startsWith("sb-")));
  expect(stored).toEqual([["mugalim_cards:student-1", '["w1:q2"]']]);
  await page.reload();
  await expect(page.getByText("Осталось 2 из 3")).toBeVisible();
  await expect(heading(page)).toHaveText("Число 7 простое.");

  const startOver = page.getByRole("button", { name: "Начать заново" });
  page.once("dialog", dialog => dialog.dismiss());
  await startOver.click();
  await expect(page.getByText("Осталось 2 из 3")).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await startOver.click();
  await expect(page.getByText("Осталось 3 из 3")).toBeVisible();
  await expect(heading(page)).toBeFocused();
  await expect(startOver).toHaveCount(0);

  await show(page).click(); await know(page).click();
  await openMy(page, "student-2", reviews, "/my/cards");
  await expect(page.getByText("Осталось 3 из 3")).toBeVisible();
});

test("the cards can be narrowed to one test or widened to every question", async ({ page }) => {
  await openMy(page, "student-1", reviews, "/my/cards");
  await page.locator(".revision select").selectOption("w2");
  await expect(page.getByText("Осталась 1 из 1")).toBeVisible();
  await expect(heading(page)).toContainText("Найдите путь");
  await page.locator(".revision select").selectOption("w1");
  await page.getByRole("button", { name: "Все вопросы (3)" }).click();
  await expect(page.getByText("Осталось 3 из 3")).toBeVisible();
  await expect(heading(page)).toContainText("Какая дробь равна");
});

test("a double tap on a verdict does not open the next answer", async ({ page }) => {
  await openMy(page, "student-1", reviews, "/my/cards");
  await show(page).click();
  await know(page).dblclick();
  await expect(heading(page)).toHaveText("Число 7 простое.");
  await expect(page.getByText("Осталось 2 из 3")).toBeVisible();
  // Wherever the second tap lands, the next answer stays closed.
  await show(page).dispatchEvent("click", { detail: 2 });
  await expect(page.getByText("Правильный ответ")).toHaveCount(0);
  await show(page).click();
  await expect(page.getByText("Правильный ответ")).toBeVisible();
});

test("after loading again a chosen test that is gone gives way to all tests", async ({ page }) => {
  const replies: Record<string, unknown> = { ...reviews };
  let list = [...attempts, work("w4", "Сломанный")];
  await openMy(page, "student-1", replies);
  await page.route("**/api/my/attempts", route => route.fulfill({ json: { attempts: list } }));
  await page.goto("/my/cards");
  await page.locator(".revision select").selectOption("w2");
  await expect(page.getByText("Осталась 1 из 1")).toBeVisible();
  list = [attempts[0], work("w5", "Степени")];
  replies.w5 = reviews.w2;
  await page.getByRole("button", { name: "Загрузить ещё раз" }).click();
  await expect(page.getByText("Осталось 3 из 3")).toBeVisible();
  await expect(page.locator(".revision select")).toHaveValue("");
});

test("a test that fails to load is named as such and can be loaded again", async ({ page }) => {
  const replies: Record<string, unknown> = { w1: reviews.w1 };
  await openMy(page, "student-1", replies, "/my/cards");
  await expect(page.getByText("Не удалось загрузить 1 тест.")).toBeVisible();
  await expect(page.getByText("Осталось 2 из 2")).toBeVisible();
  replies.w2 = reviews.w2;
  await page.getByRole("button", { name: "Загрузить ещё раз" }).click();
  await expect(page.getByText("Осталось 3 из 3")).toBeVisible();
  await expect(page.getByText("Не удалось загрузить")).toHaveCount(0);
});

test("without an open review there is no entry, and the page itself says what is needed", async ({ page }) => {
  const requests = await openMy(page, "student-1", reviews, "/my");
  await page.route("**/api/my/attempts", route => route.fulfill({ json: { attempts: attempts.map(attempt => ({ ...attempt, review: false })) } }));
  await page.goto("/my/cards");
  await expect(page.getByRole("heading", { name: "Пока нечего повторять" })).toBeVisible();
  await expect(page.getByText("если учитель включил разбор ответов, когда создавал ссылку")).toBeVisible();
  await expect(page.locator(".revision button")).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.goto("/my");
  await expect(page.getByRole("heading", { name: "Закрытый" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Повторить по карточкам/ })).toHaveCount(0);
});
