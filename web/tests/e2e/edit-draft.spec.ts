import { expect, test, type Page } from "@playwright/test";

// Unsaved edits of a test outlive Back and a closed tab. Mocked Supabase Auth and API, as in teacher-page.spec.ts.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const PREFIX = "mugalim_edit_draft:";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const variant = { title: "Дроби", instructions: "", questions: [{ id: "q1", type: "multiple_choice", question: "Вопрос 1", options: ["1/2", "1/3"], correct_answer: "1/2", explanation: "", skill_tag: "дроби" }] };
const first = { id: TEST_ID, owner_id: teacher.id, title: "Контрольная", topic: "Контрольная", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": variant } };

/** The server of the whole browser: what is saved comes back. */
async function open(page: Page) {
  const server = { row: structuredClone(first) as typeof first, failSave: false, loseAnswer: false };
  const context = page.context();
  await page.goto("/help");
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await context.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await context.route(`**/api/tests/${TEST_ID}`, route => {
    if (route.request().method() !== "PATCH") return route.fulfill({ json: { test: server.row } });
    if (server.failSave) return route.fulfill({ status: 503, json: { error: "Test could not be updated." } });
    server.row = { ...server.row, ...route.request().postDataJSON() };
    return server.loseAnswer ? route.abort() : route.fulfill({ json: { test: { id: TEST_ID, status: "published" } } });
  });
  await context.route("**/api/tests", route => route.fulfill({ json: { tests: [server.row] } }));
  await context.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await context.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await context.route(`**/api/tests/${TEST_ID}/attempts**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto("/dashboard");
  await page.locator(`a[href="/tests/${TEST_ID}"]`).first().click();
  await expect(wording(page)).toHaveValue("Вопрос 1");
  return server;
}
const wording = (page: Page) => page.getByLabel("Формулировка");
const offer = (page: Page) => page.locator("#draft-offer", { hasText: "У вас есть несохранённые изменения от" });
const restore = (page: Page) => page.getByRole("button", { name: "Восстановить изменения" });
const drafts = (page: Page) => page.evaluate(prefix => Object.keys(localStorage).filter(key => key.startsWith(prefix)).length, PREFIX);

test("an edit survives an immediate Back, is restored as unsaved and goes after saving", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const server = await open(page);
  await expect(offer(page)).toHaveCount(0);
  await wording(page).fill("Новая формулировка");
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goForward();

  await expect(offer(page)).toContainText(/изменения от \d\d:\d\d\./);
  await expect(page.getByRole("status").filter({ hasText: "изменения от" })).toHaveCount(1);
  // The saved version stays readable, but is not edited before the choice.
  await expect(wording(page)).toHaveValue("Вопрос 1");
  await expect(wording(page)).toBeDisabled();
  await expect(page.getByLabel("Название теста")).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await restore(page).click();
  await expect(offer(page)).toHaveCount(0);
  await expect(wording(page)).toHaveValue("Новая формулировка");
  await expect(wording(page)).toBeEnabled();
  await expect(page.getByText("Есть несохранённые изменения", { exact: true })).toBeVisible();
  expect(server.row.variants["Variant A"].questions[0].question).toBe("Вопрос 1");

  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  expect(server.row.variants["Variant A"].questions[0].question).toBe("Новая формулировка");
  expect(await drafts(page)).toBe(0);
  await page.goBack(); await page.goForward();
  await expect(wording(page)).toHaveValue("Новая формулировка");
  await expect(offer(page)).toHaveCount(0);
});

test("a killed tab loses nothing; discarding asks first", async ({ page, context }) => {
  await open(page);
  await wording(page).fill("До звонка");
  await expect.poll(() => drafts(page)).toBe(1); // no event tells of a killed tab
  const next = await context.newPage();
  await page.close();
  await next.goto(`/tests/${TEST_ID}`);
  await expect(offer(next)).toBeVisible();
  const discard = next.getByRole("button", { name: "Удалить изменения" });
  next.once("dialog", dialog => void dialog.dismiss());
  await discard.click();
  await expect(offer(next)).toBeVisible();
  // Leaving without a choice keeps the offer.
  await next.reload();
  next.once("dialog", dialog => void dialog.accept());
  await discard.click();
  await expect(offer(next)).toHaveCount(0);
  await expect(wording(next)).toHaveValue("Вопрос 1");
  await expect(wording(next)).toBeEnabled();
  expect(await drafts(next)).toBe(0);
});

test("a test changed meanwhile is told apart, and nothing is overwritten without the teacher", async ({ page }) => {
  const server = await open(page);
  await wording(page).fill("Старая правка");
  await page.goBack();
  server.row = { ...structuredClone(first), title: "Контрольная, новая" };
  await page.goForward();
  await expect(page.locator("#draft-offer")).toContainText("После этого тест изменили");
  await expect(page.getByRole("status").filter({ hasText: /изменения от.*После этого тест изменили.*Восстановите или удалите/ })).toHaveCount(1);
  await expect(page.getByLabel("Название теста")).toHaveValue("Контрольная, новая");
  await restore(page).click();
  await expect(page.getByLabel("Название теста")).toHaveValue("Контрольная");
  await expect(page.locator(".toolbar").getByRole("button", { name: "Вопросы" })).toBeFocused();
  expect(server.row.title).toBe("Контрольная, новая");

  // Restored but not saved: the newer version is still named on the next visit.
  await wording(page).fill("Старая правка 2");
  await page.goBack(); await page.goForward();
  await expect(page.locator("#draft-offer")).toContainText("После этого тест изменили");
  await restore(page).click();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await wording(page).fill("После сохранения");
  await page.goBack(); await page.goForward();
  await expect(offer(page)).toBeVisible();
  await expect(page.getByText(/После этого тест изменили/)).toHaveCount(0);
});

test("no draft is left once the edit is undone, or when the save got through without an answer", async ({ page }) => {
  const server = await open(page);
  await wording(page).fill("Ошибка");
  await expect.poll(() => drafts(page)).toBe(1);
  await wording(page).fill("Вопрос 1");
  await expect.poll(() => drafts(page)).toBe(0);

  server.failSave = true;
  await wording(page).fill("Сохранено?");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  await expect.poll(() => drafts(page)).toBe(1);
  server.failSave = false; server.loseAnswer = true;
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect.poll(() => server.row.variants["Variant A"].questions[0].question).toBe("Сохранено?");
  await page.goBack(); await page.goForward();
  await expect(wording(page)).toHaveValue("Сохранено?");
  await expect(offer(page)).toHaveCount(0);
  expect(await drafts(page)).toBe(0);
});

test("signing out with unsaved edits leaves no draft behind", async ({ page }) => {
  await open(page);
  const signOut = page.getByRole("button", { name: "Выйти" });
  await wording(page).fill("Ответы");
  await expect.poll(() => drafts(page)).toBe(1);
  page.once("dialog", dialog => void dialog.accept());
  await signOut.click();
  await expect(page).toHaveURL(/\/$/);
  expect(await drafts(page)).toBe(0);
});

test("signing out on the dashboard removes a draft left by Back", async ({ page }) => {
  await open(page);
  await wording(page).fill("Ответы");
  await page.goBack();
  await expect.poll(() => drafts(page)).toBe(1);
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect.poll(() => drafts(page)).toBe(0);
});

test("another teacher's drafts are removed and broken ones do not stop the page", async ({ page }) => {
  await open(page);
  await page.evaluate(([prefix, id]) => {
    localStorage.setItem(`${prefix}someone:${id}`, JSON.stringify({ at: Date.now(), base: "", title: "Чужое", variants: {} }));
    localStorage.setItem(`${prefix}teacher-1:${id}`, JSON.stringify({ at: Date.now(), base: "", title: "x", variants: { "Variant A": { title: "", questions: [{}] } } }));
  }, [PREFIX, TEST_ID]);
  await page.reload();
  await expect(wording(page)).toBeEnabled();
  await expect(offer(page)).toHaveCount(0);
  await expect.poll(() => page.evaluate(prefix => Object.keys(localStorage).some(key => key.startsWith(`${prefix}someone`)), PREFIX)).toBe(false);
});

test("a draft made in another tab goes when the teacher signs out in this one", async ({ page, context }) => {
  await open(page);
  await page.goto("/dashboard");
  await expect(page.locator(`a[href="/tests/${TEST_ID}"]`).first()).toBeVisible();
  const other = await context.newPage();
  await other.goto(`/tests/${TEST_ID}`);
  await wording(other).fill("Ответы");
  await expect.poll(() => drafts(other)).toBe(1);
  await other.close();
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect.poll(() => drafts(page)).toBe(0);
});

test("a draft found without a session is removed on any page", async ({ page }) => {
  await open(page);
  await page.evaluate(prefix => {
    Object.keys(localStorage).filter(key => key.startsWith("sb-")).forEach(key => localStorage.removeItem(key));
    localStorage.setItem(`${prefix}teacher-1:x`, JSON.stringify({ at: Date.now() }));
  }, PREFIX);
  await page.goto("/help");
  await expect.poll(() => drafts(page)).toBe(0);
});

test("until the choice the old version is neither published nor given to students", async ({ page }) => {
  await open(page);
  await wording(page).fill("Правка");
  await page.goBack(); await page.goForward();
  await expect(offer(page)).toBeVisible();
  await expect(page.getByText("Все изменения сохранены")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "В архив" })).toBeDisabled();
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(offer(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Создать и скопировать ссылку" })).toBeDisabled();
  await restore(page).click();
  await expect(page.getByRole("button", { name: /Сохранить и создать ссылку/ })).toBeEnabled();
});

for (const [status, action] of [["draft", "Опубликовать"], ["archived", "Восстановить"]]) test(`a test with the status ${status} is not published before the choice`, async ({ page }) => {
  const server = await open(page);
  server.row.status = status;
  await wording(page).fill("Правка");
  await page.goBack(); await page.goForward();
  await expect(offer(page)).toBeVisible();
  const button = page.getByRole("button", { name: action, exact: true });
  await expect(button).toBeDisabled();
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Удалить изменения" }).click();
  await expect(button).toBeEnabled();
});

test("leaving while a save is under way does not blame another device", async ({ page }) => {
  const server = await open(page);
  let answer = () => {};
  await page.route(`**/api/tests/${TEST_ID}`, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    server.row = { ...server.row, ...route.request().postDataJSON() };
    await new Promise<void>(resolve => { answer = resolve; });
    await route.fulfill({ json: { test: { id: TEST_ID } } }).catch(() => undefined);
  });
  await wording(page).fill("Первая");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect.poll(() => server.row.variants["Variant A"].questions[0].question).toBe("Первая");
  await wording(page).fill("Вторая");
  await page.goBack(); await page.goForward();
  await expect(offer(page)).toBeVisible();
  await expect(page.getByText(/После этого тест изменили/)).toHaveCount(0);
  answer();
  // Nor after the edits are restored and left once more.
  await restore(page).click();
  await expect(wording(page)).toHaveValue("Вторая");
  await page.goBack(); await page.goForward();
  await expect(offer(page)).toBeVisible();
  await expect(page.locator("#draft-offer")).not.toContainText("После этого тест изменили");
});
