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
