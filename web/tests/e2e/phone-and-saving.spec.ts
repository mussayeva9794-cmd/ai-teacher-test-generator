import { expect, test, type Page } from "@playwright/test";

// Phone layout and the visibility of save results, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const questions = Array.from({ length: 15 }, (_, i) => ({ id: `q${i}`, type: "short_answer", question: `Вопрос ${i + 1}`, correct_answer: "да", explanation: "", skill_tag: "" }));
const longName = "Нұрмұхаммедова-Сейітқазықызы Айгерім Бауыржанқызы";
const longEmail = "aigerim.nurmukhammedova-seiitkazykyzy.2011@school-gymnasium.edu.kz";

async function open(page: Page, path: string, title = "Дроби") {
  const saves: Record<string, unknown>[] = [];
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests/t1**", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { test: { id: "t1", title, topic: "", language: "russian", grade_level: "", status: "published", variants: { "Variant A": { title: "Дроби", instructions: "", questions } } } } });
    saves.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: "Test could not be updated." } });
  });
  await page.route("**/api/tests/t1/share", route => route.request().method() === "GET" ? route.fulfill({ json: { links: [] } }) : route.fulfill({ status: 503, json: { error: "Request failed (503)" } }));
  await page.route("**/api/tests/t1/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [{ id: "c1", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: [
    { id: "m1", email: longEmail, full_name: longName, name: longName, student_id: null, created_at: "2026-09-01T00:00:00Z" },
  ] }] } }));
  await page.goto(path);
  return saves;
}
const pageWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

test("a failed save or link is announced on the screen the teacher is looking at", async ({ page }) => {
  await open(page, "/tests/t1");
  const wording = await page.getByLabel("Формулировка").last().inputValue();
  await page.getByLabel("Формулировка").last().fill("Новый вопрос");
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await page.getByRole("button", { name: "Сохранить" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "Не удалось изменить тест." });
  await expect(alert).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(2000);
  await page.locator(".page-notice").getByRole("button", { name: "Закрыть" }).click();
  await expect(alert).toHaveCount(0);

  // With unsaved edits a link would be stopped by the failed save, see journal-and-links.spec.ts.
  await page.getByLabel("Формулировка").last().fill(wording);
  await page.getByRole("button", { name: "Поделиться" }).click();
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Создать и скопировать ссылку" }).click();
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(page.getByRole("alert").filter({ hasText: "Нет связи с сервером" })).toBeInViewport({ ratio: 1 });
  expect(await pageWidth(page)).toBeLessThanOrEqual(390);
});

test("a failed CSV export is announced at the journal, not at the top of the tab", async ({ page }) => {
  await open(page, "/tests/t1");
  const attempts = Array.from({ length: 30 }, (_, i) => ({ id: `a${i}`, student_name: `Ученик ${i}`, variant_name: "Variant A", percentage: 100, answers: {}, submitted_at: "2026-10-24T09:30:00Z", result: { per_question: [] } }));
  await page.route("**/api/tests/t1/attempts**", route => route.request().url().includes("all=true")
    ? route.fulfill({ status: 503, json: { error: "Request failed (503)" } })
    : route.fulfill({ json: { attempts, summary: { count: 30, graded_count: 30, pending_review: 0, average: 100 }, total_pages: 1 } }));
  await page.setViewportSize({ width: 390, height: 440 });
  await page.getByRole("button", { name: "Результаты" }).click();
  await page.getByRole("button", { name: "Обновить" }).click();
  await page.getByRole("button", { name: /CSV/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Нет связи с сервером" })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
});

test("a cleared title is not sent: the field is marked, focused and on screen", async ({ page }) => {
  const saves = await open(page, "/tests/t1");
  await page.setViewportSize({ width: 390, height: 440 });
  const title = page.getByLabel("Название теста");
  await title.fill("  ");
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Введите название теста." })).toBeInViewport({ ratio: 1 });
  await expect(title).toBeFocused();
  await expect(title).toBeInViewport({ ratio: 1 });
  const bar = (await page.locator(".save-bar").boundingBox())!;
  expect((await title.boundingBox())!.y).toBeGreaterThan(bar.y + bar.height);
  await expect(title).toHaveAttribute("aria-invalid", "true");
  expect(saves).toEqual([]);
});

test("an old test without a title can still be archived", async ({ page }) => {
  const saves = await open(page, "/tests/t1", "");
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "В архив" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].status).toBe("archived");
  expect("title" in saves[0]).toBe(false);
});

for (const width of [390, 320]) {
  test(`long names on Classes fit a ${width}px phone, with 16px controls`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await open(page, "/classes");
    const remove = page.getByRole("button", { name: "Убрать" });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: 1 });
    expect(await pageWidth(page)).toBeLessThanOrEqual(width);
    const sizes = await page.locator("input, textarea, select").evaluateAll(items => items.map(item => parseFloat(getComputedStyle(item).fontSize)));
    expect(sizes.length).toBeGreaterThan(3);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16);
    // The larger language choice must not push the public header past the edge.
    await page.goto("/");
    expect(await pageWidth(page)).toBeLessThanOrEqual(width);
  });
}

test("a failed class list does not claim there are no classes", async ({ page }) => {
  await open(page, "/privacy");
  await page.route("**/api/classes", route => route.fulfill({ status: 503, json: { error: "Request failed (503)" } }));
  await page.goto("/classes");
  await expect(page.getByRole("alert").filter({ hasText: "Нет связи с сервером" })).toBeVisible();
  await expect(page.locator(".panel.soft")).toHaveCount(0);
});

for (const [locale, title, home] of [["ru", "Страница не найдена", "На главную"], ["kk", "Бет табылмады", "Басты бет"]]) {
  test(`an unknown address answers 404 in the chosen language (${locale})`, async ({ page, context }) => {
    await context.addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
    expect((await page.goto("/nope"))!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: home })).toHaveAttribute("href", "/");
  });
}
