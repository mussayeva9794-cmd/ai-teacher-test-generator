import { expect, test, type Page } from "@playwright/test";
import { dictionaries } from "../../lib/i18n/dictionaries";

// The page about what the site can do, and the ways to it, against a mocked API (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const row = { id: "t1", title: "Дроби", topic: "Математика", grade_level: "7", status: "draft", language: "russian", created_at: "2026-10-20T10:00:00Z" };
type Locale = keyof typeof dictionaries;

async function signedIn(page: Page, { tests = [] as unknown[], locale = "ru" as Locale, teacherOnly = false } = {}) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error" && /hydrat/i.test(message.text())) errors.push(message.text()); });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/**", route => route.fulfill({ status: 500, json: { error: "Not mocked" } }));
  await page.route("**/api/tests", route => teacherOnly ? route.fulfill({ status: 403, json: { error: "Teacher sign-in required." } }) : route.fulfill({ json: { tests } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  return errors;
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("an empty dashboard offers the guide next to creating the first test", async ({ page }) => {
  const errors = await signedIn(page);
  await page.goto("/dashboard");
  const empty = page.locator(".empty-state");
  await expect(empty.getByRole("link", { name: "Создать первый тест" })).toHaveAttribute("href", "/create");
  await empty.getByRole("link", { name: "Что умеет Mugalim AI" }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page).toHaveTitle("Что умеет Mugalim AI");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Что умеет Mugalim AI");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(Object.values(dictionaries.ru.help.sections));
  expect(errors).toEqual([]);
});

test("the guide is always one link away on the tests and classes pages", async ({ page }) => {
  await signedIn(page, { tests: [row] });
  for (const path of ["/dashboard", "/classes"]) {
    await page.goto(path);
    if (path === "/dashboard") await expect(page.getByRole("heading", { name: "Дроби" })).toBeVisible();
    await page.locator(".page-head").getByRole("link", { name: "Что умеет Mugalim AI" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Что умеет Mugalim AI");
  }
  await page.getByRole("navigation", { name: "Меню учителя" }).getByRole("link", { name: "Тесты" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a student who opens the dashboard is not offered the teacher's guide", async ({ page }) => {
  await signedIn(page, { teacherOnly: true });
  await page.goto("/dashboard");
  await expect(page.getByText("Этот раздел доступен только учителю", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Что умеет Mugalim AI" })).toHaveCount(0);
});

test("every link of the guide leads to a working page that has the named button", async ({ page }) => {
  const errors = await signedIn(page);
  await page.goto("/help");
  const entries = page.locator(".guide li");
  await expect(entries).toHaveCount(Object.keys(dictionaries.ru.help.items).length);
  const addresses = await page.locator("main a").evaluateAll(links => [...new Set(links.map(link => link.getAttribute("href")!))]);
  expect(addresses.filter(href => !href.startsWith("#")).sort()).toEqual(["/classes", "/create", "/create/own", "/create/written", "/dashboard"]);
  for (const href of addresses.filter(href => href.startsWith("#"))) await expect(page.locator(href)).toHaveCount(1);

  const { nav, create, own, written, classes, dashboard } = dictionaries.ru;
  for (const [link, url, heading] of [
    [`Страница «${nav.tests}»`, "/dashboard", dashboard.title], [`Страница «${nav.create}»`, "/create", create.title], [`Страница «${nav.classes}»`, "/classes", classes.title],
    [own.openFromCreate, "/create/own", own.title], [written.openFromCreate, "/create/written", written.title],
  ]) {
    await page.goto("/help");
    await page.locator("main").getByRole("link", { name: link, exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`${url}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
  }
  await page.goto("/create");
  await expect(page.getByRole("button", { name: create.generate })).toBeVisible();
  for (const name of [own.openFromCreate, written.openFromCreate]) await expect(page.getByRole("link", { name })).toBeVisible();
  await page.goto("/classes");
  await expect(page.getByRole("button", { name: classes.create })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the list of sections jumps to a section from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/help");
  await page.getByRole("navigation", { name: "Разделы" }).getByRole("link", { name: "На уроке у доски" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "На уроке у доски" })).toBeInViewport();
});

for (const locale of ["ru", "kk", "en"] as const) {
  test(`the guide and both ways to it fit a 360px phone (${locale})`, async ({ page }) => {
    await signedIn(page, { locale });
    await page.setViewportSize({ width: 360, height: 740 });
    const { help, dashboard } = dictionaries[locale];
    await page.goto("/dashboard");
    await expect(page.getByRole("link", { name: dashboard.createFirst })).toBeVisible();
    await expect(page.getByRole("link", { name: help.title })).toHaveCount(2);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.goto("/classes");
    await expect(page.getByRole("link", { name: help.title })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.goto("/help");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(help.title);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    // A button name that ends in a question mark is not followed by a full stop.
    const where = await page.locator(".guide li p:last-child").allTextContents();
    expect(where).toHaveLength(Object.keys(help.items).length);
    expect(where.filter(line => /[.?!]\./.test(line))).toEqual([]);
    expect(where.filter(line => line.includes(`${dictionaries[locale].classes.picker.open} ${help.when.twoStudents}`))).toHaveLength(1);
    // Nothing is cut off inside the panels either.
    expect(await page.locator(".guide .panel, .guide li, .guide a, .page-head a").evaluateAll(parts => parts.filter(part => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline" || part.getBoundingClientRect().right > 360).length)).toBe(0);
  });
}
