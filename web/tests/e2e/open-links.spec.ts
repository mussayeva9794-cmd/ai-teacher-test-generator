import { expect, test, type Page } from "@playwright/test";

// "Now running" above the teacher's library against a mocked API (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const NOW = new Date("2026-10-24T05:00:00Z"); // 10:00 in Almaty
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const library = [{ id: "t1", title: "Обыкновенные дроби", topic: "Математика", grade_level: "7", status: "published", language: "russian", created_at: "2026-10-20T10:00:00Z" }];
const link = (id: string, title: string, changes = {}) => ({
  id, test_id: "t1", title, language: "russian", class_id: null, class_name: null, listed: false, variant_name: "Variant A",
  deadline_at: null, created_at: "2026-10-23T05:00:00Z", url: `https://example.com/s/${id}`, submitted: 0, total: null, ...changes,
});
const running = [
  link("one", "Обыкновенные дроби", { class_id: "a", class_name: "7А", deadline_at: "2026-10-24T15:00:00Z", submitted: 18, total: 25 }),
  link("two", "Обыкновенные дроби", { class_id: "b", class_name: "7Б", deadline_at: "2026-10-25T04:00:00Z", submitted: 24, total: 24 }),
  link("three", "Проценты и пропорции в задачах о покупках", { test_id: "t3", listed: true, deadline_at: "2026-10-26T13:00:00Z", submitted: 3, total: 10 }),
  link("four", "Степени", { test_id: "t4", submitted: 5 }),
  link("five", "Забытый тест", { test_id: "t5", created_at: "2026-09-01T05:00:00Z", submitted: 2 }),
];

async function openLibrary(page: Page, state: { links: unknown[] | null }, width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await page.clock.install({ time: NOW });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: NOW.getTime() / 1000 + 86_400, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests", route => route.fulfill({ json: { tests: library } }));
  await page.route("**/api/links/open", route => state.links ? route.fulfill({ json: { links: state.links } }) : route.fulfill({ status: 503, json: { error: "Could not load links." } }));
  const answered = page.waitForResponse("**/api/links/open");
  await page.goto("/dashboard");
  await answered;
  await expect(page.locator("a.panel h3")).toHaveText(["Обыкновенные дроби"]);
}
const panel = (page: Page) => page.getByRole("region", { name: "Сейчас идут" });

test("a teacher sees at a glance what is open, until when and how many have submitted", async ({ page }) => {
  await openLibrary(page, { links: running });
  const rows = panel(page).getByRole("listitem");
  await expect(rows).toHaveCount(4);
  for (const [index, parts] of [["7А", "сегодня до 20:00", "Сдали: 18 из 25"], ["7Б", "завтра до 09:00", "Сдали: 24 из 24"],
    ["По списку почт", "осталось 2 дня, до 26 окт., 18:00", "Сдали: 3 из 10"], ["Для всех, у кого есть ссылка", "без срока сдачи", "Сдали: 5"]].entries()) {
    for (const part of parts) await expect(rows.nth(index)).toContainText(part);
  }
  const bar = panel(page).getByRole("progressbar", { name: "Обыкновенные дроби, 7А" });
  await expect(bar).toHaveAttribute("aria-valuenow", "18");
  await expect(bar).toHaveAttribute("aria-valuemax", "25");
  // Without a known total there is no bar; a reminder is only for a class somebody has not finished.
  await expect(panel(page).getByRole("progressbar")).toHaveCount(3);
  await expect(panel(page).getByRole("button", { name: /^Напомнить/ })).toHaveCount(1);

  await expect(panel(page)).not.toContainText("Вариант");

  // A forgotten link without a deadline is only in the full list.
  await expect(panel(page)).not.toContainText("Забытый тест");
  const more = panel(page).getByRole("button", { name: "Показать все (5)" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await expect(rows).toHaveCount(5);
  await expect(rows.last()).toContainText("Забытый тест");
  const less = panel(page).getByRole("button", { name: "Свернуть" });
  await expect(less).toBeFocused();
  await less.click();
  await expect(rows).toHaveCount(4);
});

test("results open on their tab, and a ready reminder is copied from the panel", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openLibrary(page, { links: running });
  await panel(page).getByRole("button", { name: "Напомнить: Обыкновенные дроби, 7А" }).click();
  const text = "Напоминание о тесте: Обыкновенные дроби\nСрок сдачи: 24 октября в 20:00\nhttps://example.com/s/one\n\nВойдите через Google с той почтой, которая есть у учителя в списке класса.\nЕсли что-то не получается, напишите учителю.\nЕсли вы уже сдали тест, ничего делать не нужно.";
  await expect(panel(page).getByLabel("Текст сообщения")).toHaveValue(text);
  await panel(page).getByRole("button", { name: "Скопировать", exact: true }).click();
  await expect(panel(page).getByText("Сообщение скопировано.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);

  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { ...library[0], variants: {} } } }));
  await page.route("**/api/tests/t1/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/t1/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } }));
  await panel(page).getByRole("link", { name: "Результаты: Обыкновенные дроби, 7А" }).click();
  await expect(page).toHaveURL(/\/tests\/t1\?tab=results$/);
  await expect(page.getByText("Сдано работ")).toBeVisible();
});

test("the numbers are new after a return to the page, and a link leaves the list at its deadline", async ({ page }) => {
  const state: { links: unknown[] | null } = { links: running.slice(0, 2) };
  await openLibrary(page, state);
  const comeBack = () => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
  state.links = [{ ...running[0], submitted: 21 }, running[1]];
  await comeBack();
  await expect(panel(page)).toContainText("Сдали: 21 из 25");
  // A failed refresh keeps the last known numbers.
  state.links = null;
  const failed = page.waitForResponse("**/api/links/open");
  await comeBack();
  await failed;
  await expect(panel(page)).toContainText("Сдали: 21 из 25");
  await page.clock.fastForward("10:01:00");
  await expect(panel(page).getByRole("listitem")).toHaveCount(1);
  await expect(panel(page)).toContainText("завтра до 09:00");
});

test("without open links, or when they cannot be loaded, the library is as before", async ({ page }) => {
  for (const links of [[], null]) {
    await page.unrouteAll();
    await openLibrary(page, { links });
    await expect(panel(page)).toHaveCount(0);
    await expect(page.locator(".error")).toHaveCount(0);
  }
});

test("open links of one class to the same test are told apart by the variant, or by the time of creation", async ({ page }) => {
  await openLibrary(page, { links: [running[0], { ...running[0], id: "other", variant_name: "Variant B" }, running[1], { ...running[1], id: "again", created_at: "2026-10-21T05:00:00Z" }] });
  await expect(panel(page).getByRole("listitem").locator("b")).toHaveText(["7А · Вариант A", "7А · Вариант B",
    "7Б · Вариант A · ссылка создана 23 окт., 10:00", "7Б · Вариант A · ссылка создана 21 окт., 10:00"]);
});

test("only forgotten links: one short line instead of a list", async ({ page }) => {
  await openLibrary(page, { links: [running[4]] });
  await expect(panel(page)).toContainText("Открыты только старые ссылки без срока сдачи.");
  await expect(panel(page).getByRole("listitem")).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Показать все (1)" }).click();
  await expect(panel(page).getByRole("listitem")).toHaveCount(1);
});

test("a phone shows two rows first, and the rest on request", async ({ page }) => {
  await openLibrary(page, { links: running.slice(0, 3) }, 375);
  const rows = panel(page).getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await panel(page).getByRole("button", { name: "Показать все (3)" }).click();
  await expect(rows).toHaveCount(3);
  await panel(page).getByRole("button", { name: "Свернуть" }).click();
  await expect(rows).toHaveCount(2);
  // On a wide screen all three are in sight already, and with two a phone needs no button either.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(rows).toHaveCount(3);
  await expect(panel(page).getByRole("button", { name: /^Показать все/ })).toHaveCount(0);
  await page.unrouteAll();
  await openLibrary(page, { links: running.slice(0, 2) }, 375);
  await expect(rows).toHaveCount(2);
  await expect(panel(page).getByRole("button", { name: /^Показать все/ })).toHaveCount(0);
});

test("the library appears together with the panel, but does not wait for a slow one", async ({ page }) => {
  await openLibrary(page, { links: [] });
  let release = () => {};
  await page.route("**/api/links/open", async route => {
    await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ json: { links: running } });
  });
  const card = page.locator("a.panel h3");
  const asked = page.waitForRequest("**/api/links/open");
  await page.reload();
  await asked;
  // Nothing has answered for the panel, and the library is here.
  await expect(card).toBeVisible({ timeout: 3_000 });
  await expect(panel(page)).toHaveCount(0);
  release();
  await expect(panel(page)).toBeVisible();

  // With the clock standing still the cap never comes: the list is drawn only once the panel has answered.
  await page.clock.pauseAt(new Date(NOW.getTime() + 3_600_000));
  const askedAgain = page.waitForRequest("**/api/links/open"), listed = page.waitForResponse("**/api/tests");
  await page.reload();
  await Promise.all([askedAgain, listed]);
  await expect(page.getByText("Загружаем тесты...")).toBeVisible();
  await expect(card).toHaveCount(0);
  release();
  await expect(card).toBeVisible();
  await expect(panel(page)).toBeVisible();
});

for (const locale of ["ru", "kk", "en"]) {
  test(`the panel fits a 360px phone (${locale})`, async ({ page }) => {
    await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
    await openLibrary(page, { links: [link("long", "Оченьдлинноеназваниебезпробелов".repeat(3), { ...running[0], title: "Оченьдлинноеназваниебезпробелов".repeat(3) }), ...running] }, 360);
    const list = page.locator(".open-links");
    await list.locator(":scope > .btn").click();
    await expect(list.getByRole("listitem")).toHaveCount(6);
    await list.locator(".share-message > button").first().click();
    await expect(list.locator("textarea")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    expect(await list.locator("a, button, h3, p").evaluateAll(parts => parts.filter(part => part.scrollWidth > part.clientWidth + 1).length)).toBe(0);
    for (const control of await list.locator(".btn").all()) expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}
