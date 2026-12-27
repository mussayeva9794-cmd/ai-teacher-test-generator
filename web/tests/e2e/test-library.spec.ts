import { expect, test, type Page } from "@playwright/test";

// Search and sorting in the teacher's library against a mocked API (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ viewport: { width: 360, height: 800 } });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const row = (id: number, title: string, topic: string, grade_level: string, status = "draft") =>
  ({ id: `t${id}`, title, topic, grade_level, status, language: "russian", created_at: `2026-10-${20 - id}T10:00:00Z` });
const library = [
  row(1, "Тест 10", "Дроби", "7"), row(2, "Тест 2", "Зелёные растения", "7 класс"), row(3, "Диктант", "Осень", "5 класс"),
  row(4, "Тест 1", "Проценты", "6 класс", "published"), row(5, "Алгебра", "Степени", "8 класс", "published"),
];

async function openLibrary(page: Page, tests: unknown[]) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests", route => route.fulfill({ json: { tests } }));
  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: /^Все/ })).toContainText(String(tests.length));
}

test("a teacher finds a test, sorts the list and recovers from an empty search", async ({ page }) => {
  await openLibrary(page, library);
  const titles = page.locator("a.panel h3");
  const search = page.getByLabel("Найти тест");
  const status = page.getByRole("search").getByRole("status");
  await expect(titles).toHaveText(["Тест 10", "Тест 2", "Диктант", "Тест 1", "Алгебра"]);
  await page.getByLabel("Сортировка").selectOption("title");
  await expect(titles).toHaveText(["Алгебра", "Диктант", "Тест 1", "Тест 2", "Тест 10"]);
  await page.getByLabel("Сортировка").selectOption("oldest");
  await expect(titles.first()).toHaveText("Алгебра");

  await search.fill(" 7 класс  ТЕСТ ");
  await expect(titles).toHaveText(["Тест 2", "Тест 10"]);
  await expect(status).toHaveText("Найдено 2 теста");

  await page.getByRole("button", { name: /^Архив/ }).click();
  await expect(page.getByRole("heading", { name: "По запросу «7 класс ТЕСТ» ничего не найдено" })).toBeVisible();
  await expect(page.getByText("Найдено во всех тестах: 2.")).toBeVisible();
  await page.getByRole("button", { name: "Показать во всех тестах" }).click();
  await expect(titles).toHaveCount(2);
  await expect(page.getByRole("button", { name: /^Все/ })).toBeInViewport({ ratio: 1 });

  await search.fill("такого-нет-".repeat(10));
  await expect(status).toHaveText("Найдено 0 тестов");
  await expect(page.getByRole("button", { name: "Показать во всех тестах" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const control of [search, page.getByLabel("Сортировка")]) {
    expect(await control.evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole("button", { name: "Очистить поиск" }).click();
  await expect(search).toBeFocused();
  await expect(titles).toHaveCount(5);
  await expect(status).toBeEmpty();
});

test("an empty tab explains itself; only an empty library invites to create a first test", async ({ page }) => {
  await openLibrary(page, library.slice(0, 2));
  await expect(page.getByRole("search")).toHaveCount(0);
  for (const [tab, title] of [["Активные", "Активных тестов нет"], ["Архив", "Архив пуст"]]) {
    await page.getByRole("button", { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByRole("link", { name: "Создать первый тест" })).toHaveCount(0);
  }
  await page.unrouteAll();
  await openLibrary(page, []);
  await expect(page.getByRole("link", { name: "Создать первый тест" })).toBeVisible();
});

test("submitted works show on the cards, and works to check are one tap away", async ({ page }) => {
  await openLibrary(page, [
    { ...library[0], submitted: 0, to_check: 0 }, library[1], { ...library[2], submitted: 24, to_check: 0 },
    { ...library[3], submitted: 128, to_check: 113 }, { ...library[4], status: "archived", submitted: 2, to_check: 1 },
  ]);
  const titles = page.locator("a.panel h3");
  await expect(page.getByText(/^Сдали: /)).toHaveText(["Сдали: 24", "Сдали: 128", "Сдали: 2"]);
  await expect(page.getByRole("link", { name: /^Проверить: / })).toHaveText(["Проверить: 113", "Проверить: 1"]);
  await expect(page.locator("a a")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const waiting = page.getByRole("button", { name: /^Ждут проверки/ });
  await expect(waiting).toContainText("2");
  await expect(waiting).toBeInViewport({ ratio: 1 });
  await waiting.click();
  await expect(waiting).toHaveAttribute("aria-pressed", "true");
  await expect(titles).toHaveText(["Тест 1", "Алгебра"]);
  await page.getByLabel("Найти тест").fill("диктант");
  await expect(page.getByText("Найдено во всех тестах: 1.")).toBeVisible();
  await page.getByRole("button", { name: "Показать во всех тестах" }).click();
  await expect(titles).toHaveText(["Диктант"]);
  await expect(waiting).toHaveAttribute("aria-pressed", "false");
  await page.getByLabel("Найти тест").fill("");

  await page.route("**/api/tests/t4**", route => route.fulfill({ json: { test: { ...library[3], variants: {} } } }));
  await page.route("**/api/tests/t4/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/t4/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 128, graded_count: 15, pending_review: 113, average: 70 }, total_pages: 1 } }));
  await page.getByRole("link", { name: "Проверить: 113. Тест 1" }).click();
  await expect(page).toHaveURL(/\/tests\/t4\?tab=results$/);
  await expect(page.getByText("Ждут ручной проверки")).toBeVisible();
  await page.goto("/tests/t4");
  await expect(page.getByRole("button", { name: "Вопросы" })).toHaveClass("active");
});

test("without works to check there is no such tab", async ({ page }) => {
  await openLibrary(page, library);
  await expect(page.getByRole("button", { name: /^Ждут проверки/ })).toHaveCount(0);
  await expect(page.getByText(/^(Сдали|Проверить): /)).toHaveCount(0);
});

test("results opened from the library never claim that nobody has submitted before they load", async ({ page }) => {
  await openLibrary(page, library);
  const held: ((status: number) => void)[] = [];
  const answer = async (status: number) => {
    await expect.poll(() => held.length).toBeGreaterThan(0);
    held.splice(0).forEach(release => release(status));
  };
  await page.route("**/api/tests/t4", route => route.fulfill({ json: { test: { ...library[3], variants: {} } } }));
  await page.route("**/api/tests/t4/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/t4/attempts**", async route => {
    const status = await new Promise<number>(resolve => { held.push(resolve); });
    await route.fulfill(status === 200 ? { json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } } : { status, json: { error: "Could not load results." } });
  });
  const loading = page.getByRole("status").filter({ hasText: "Загрузка..." });
  const figures = page.getByText("Сдано работ");
  const empty = page.getByText("Ученики ещё не отправили ответы.");
  const open = async () => {
    await page.goto("/tests/t4?tab=results");
    await expect(loading).toBeVisible();
    await expect(figures.or(empty)).toHaveCount(0);
  };
  await open();
  await answer(503);
  const retry = page.getByRole("button", { name: "Обновить" });
  await expect(page.getByRole("alert").filter({ hasText: "результаты" })).toBeVisible();
  await expect(loading.or(figures).or(empty)).toHaveCount(0);
  await retry.click();
  await answer(200);
  await expect(empty).toBeVisible();
  await expect(figures).toBeVisible();

  await open();
  await answer(200);
  await expect(empty).toBeVisible();
  // A later refresh keeps the figures on the screen while it waits.
  await retry.click();
  await expect.poll(() => held.length).toBe(1);
  await expect(figures).toBeVisible();
  await expect(loading).toHaveCount(0);
  await answer(200);
});
