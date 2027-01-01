import { expect, test, type Page } from "@playwright/test";
import { dictionaries } from "../../lib/i18n/dictionaries";

// A ready sample for a teacher with an empty library, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const ID = "99999999-9999-4999-8999-999999999999";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const row = (id: number) => ({ id: `t${id}`, title: `Тест ${id}`, topic: "Дроби", grade_level: "7 класс", status: "draft", language: "russian", created_at: "2026-10-20T10:00:00Z" });
type Locale = keyof typeof dictionaries;
type Reply = number | "offline";

/** `replies`: to the import requests, in order. `list`: the reply to the library request, held until `release`. */
async function signIn(page: Page, { locale = "ru" as Locale, tests = [] as unknown[], replies = [200] as Reply[], list = 200, release = Promise.resolve() } = {}) {
  const imports: string[] = [], errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests", async route => { await release; await route.fulfill(list === 200 ? { json: { tests } } : { status: list, json: { error: list === 403 ? "Teacher sign-in required." : "Database error" } }); });
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${ID}`, route => route.fulfill({ json: { test: { ...JSON.parse(imports.at(-1)!).test, id: ID, owner_id: teacher.id, status: "draft", created_at: "2026-10-20T10:00:00Z" } } }));
  await page.route(`**/api/tests/${ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route(`**/api/tests/${ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.route("**/api/tests/import", async route => {
    const reply = replies[Math.min(imports.push(route.request().postData()!), replies.length) - 1];
    await new Promise(done => setTimeout(done, 300));
    if (reply === "offline") return route.abort("internetdisconnected");
    return route.fulfill(reply === 200 ? { json: { id: ID } } : { status: reply, json: { error: "Could not create the test from the file." } });
  });
  return { imports, errors };
}
const sampleButton = (page: Page, locale: Locale = "ru") => page.getByRole("button", { name: dictionaries[locale].dashboard.sample });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const locale of ["ru", "kk", "en"] as const) for (const [device, width] of [["phone", 360], ["desktop", 1280]] as const) {
  test(`${device}, ${locale}: an empty library gives a ready test in one click`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    const { imports, errors } = await signIn(page, { locale });
    const { dashboard: d, testPage: p } = dictionaries[locale];
    await page.goto("/dashboard");
    await expect(sampleButton(page, locale)).toHaveAccessibleDescription(d.sampleText);
    await expect(page.getByRole("link", { name: d.createFirst })).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await sampleButton(page, locale).dblclick({ force: true });
    const creating = page.getByRole("button", { name: d.sampleCreating });
    await expect(creating).toHaveAttribute("aria-disabled", "true");
    await expect(creating).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: d.sampleCreating })).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`/tests/${ID}\\?sample=1$`));
    expect(imports).toHaveLength(1);
    const { title, language } = JSON.parse(imports[0]).test;
    expect(language).toBe({ ru: "russian", kk: "kazakh", en: "english" }[locale]);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText(p.sampleHint)).toBeVisible();
    await expect(page.locator(".question-editor")).toHaveCount(6);
    await expect(page.locator(".question-editor.has-problem")).toHaveCount(0);
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.getByRole("button", { name: p.tabShare }).click();
    await expect(page.getByText(p.sampleHint)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("after an error the teacher tries again from the keyboard: the focus stays on the button", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const { imports } = await signIn(page, { replies: [503, "offline", 200] });
  await page.goto("/dashboard");
  const alert = page.locator(".error[role=alert]");
  await sampleButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(alert).toHaveText("Не удалось создать пример. Попробуйте ещё раз.");
  await expect(sampleButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(alert).toHaveText("Нет связи с сервером. Проверьте интернет и повторите попытку.");
  await expect(sampleButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(alert).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/tests/${ID}`));
  expect(imports).toHaveLength(3);
});

test("a teacher who has gone to another page meanwhile stays there", async ({ page }) => {
  const { imports } = await signIn(page);
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  await page.route("**/api/tests/import", async route => { await held; await route.fallback(); });
  await page.goto("/dashboard");
  await sampleButton(page).click();
  await page.getByRole("link", { name: "Создать первый тест" }).click();
  await expect(page).toHaveURL(/\/create$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries.ru.create.title);
  const answered = page.waitForResponse("**/api/tests/import");
  answer();
  await (await answered).finished();
  await page.waitForTimeout(1000);
  await expect(page).toHaveURL(/\/create$/);
  expect(imports).toHaveLength(1);
});

for (const [where, name, path] of [["empty state", "Создать первый тест", "/create"], ["header", "Классы", "/classes"]] as const) {
  test(`a page chosen in the ${where} wins even when it loads slower than the import`, async ({ page }) => {
    const { imports } = await signIn(page);
    let load = () => {};
    const held = new Promise<void>(done => { load = done; });
    await page.route(url => url.pathname === path && url.searchParams.has("_rsc"), async route => { await held; await route.continue(); });
    await page.goto("/dashboard");
    const answered = page.waitForResponse("**/api/tests/import");
    await sampleButton(page).click();
    await page.getByRole("link", { name, exact: true }).click();
    await (await answered).finished();
    await page.waitForTimeout(700);
    // Still the library: the chosen page has not loaded yet.
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries.ru.dashboard.title);
    load();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    expect(imports).toHaveLength(1);
  });
}

test("a link opened in a new tab does not stop the sample from opening", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard");
  await sampleButton(page).click();
  await page.getByRole("link", { name: "Создать первый тест" }).click({ modifiers: ["ControlOrMeta"] });
  await expect(page).toHaveURL(new RegExp(`/tests/${ID}`));
});

/** Starts the sample, goes to another page and comes back while the import is held. */
async function comeBack(page: Page, { replies = [200] as Reply[], meanwhile = async () => {} } = {}) {
  const tests: unknown[] = [];
  const { imports } = await signIn(page, { tests, replies });
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  await page.route("**/api/tests/import", async route => { await held; await route.fallback(); });
  const sent: string[] = [];
  page.on("request", request => { if (request.url().endsWith("/api/tests/import")) sent.push(request.url()); });
  await page.goto("/dashboard");
  await sampleButton(page).click();
  await page.getByRole("link", { name: "Создать первый тест" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries.ru.create.title);
  await meanwhile();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(dictionaries.ru.dashboard.title);
  return { tests, imports, sent, answer };
}
const busyButton = (page: Page) => page.getByRole("button", { name: dictionaries.ru.dashboard.sampleCreating });

test("a teacher who comes back during the import waits for the same sample and sees it in the list", async ({ page }) => {
  const { tests, sent, answer } = await comeBack(page);
  await expect(busyButton(page)).toHaveAttribute("aria-disabled", "true");
  await busyButton(page).click({ force: true });
  await page.waitForTimeout(300);
  expect(sent).toHaveLength(1);
  tests.push({ ...row(1), title: "Пример теста" });
  answer();
  await expect(page.getByRole("heading", { name: "Пример теста" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/dashboard$/);
  expect(sent).toHaveLength(1);
});

test("when the import fails after coming back, the teacher sees it and tries again", async ({ page }) => {
  const { sent, answer } = await comeBack(page, { replies: [503, 200] });
  await expect(busyButton(page)).toBeVisible();
  answer();
  await expect(page.locator(".error[role=alert]")).toHaveText("Не удалось создать пример. Попробуйте ещё раз.");
  await sampleButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/tests/${ID}`));
  expect(sent).toHaveLength(2);
});

test("the import of one teacher does not show to another who signs in on the same page", async ({ page }) => {
  await comeBack(page, { meanwhile: () => page.evaluate(() => {
    const key = Object.keys(localStorage).find(name => name.endsWith("-auth-token"))!;
    localStorage.setItem(key, localStorage.getItem(key)!.replace("teacher-1", "teacher-2"));
  }) });
  await expect(sampleButton(page)).toHaveAttribute("aria-disabled", "false");
  await expect(busyButton(page)).toHaveCount(0);
});

test("once the sample is published, the hint no longer asks to publish it", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard");
  await sampleButton(page).click();
  const hint = page.getByText(dictionaries.ru.testPage.sampleHint);
  await expect(hint).toBeVisible();
  await page.getByRole("button", { name: "Опубликовать", exact: true }).click();
  await expect(page.getByRole("button", { name: "Опубликовать", exact: true })).toHaveCount(0);
  await expect(page.locator(".question-editor")).toHaveCount(6);
  await expect(hint).toHaveCount(0);
});

test("a library with tests never offers the sample: not in an empty tab, not after an empty search", async ({ page }) => {
  await signIn(page, { tests: [1, 2, 3, 4, 5].map(row) });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Тест 1" })).toBeVisible();
  await expect(sampleButton(page)).toHaveCount(0);
  await page.getByRole("button", { name: /^Архив/ }).click();
  await expect(page.getByRole("heading", { name: "Архив пуст" })).toBeVisible();
  await expect(sampleButton(page)).toHaveCount(0);
  await page.getByLabel("Найти тест").fill("такого нет");
  await expect(page.getByRole("heading", { name: /ничего не найдено/ })).toBeVisible();
  await expect(sampleButton(page)).toHaveCount(0);
});

test("the sample is not offered while the library loads", async ({ page }) => {
  let release = () => {};
  await signIn(page, { release: new Promise<void>(done => { release = done; }) });
  await page.goto("/dashboard");
  await expect(page.getByText("Загружаем тесты...")).toBeVisible();
  await expect(sampleButton(page)).toHaveCount(0);
  release();
  await expect(sampleButton(page)).toBeVisible();
});

for (const [who, list, message] of [["after a load error", 500, "Не удалось загрузить тесты."], ["to a student", 403, "Этот раздел доступен только учителю."]] as const) {
  test(`the sample is not offered ${who}`, async ({ page }) => {
    await signIn(page, { list });
    await page.goto("/dashboard");
    await expect(page.getByText(message)).toBeVisible();
    await expect(sampleButton(page)).toHaveCount(0);
  });
}

test("the sample opens on the board and for printing, and the hint is only for the sample", async ({ page }) => {
  await signIn(page);
  await page.goto("/dashboard");
  await sampleButton(page).click();
  await page.getByRole("button", { name: "Провести на доске" }).click();
  await expect(page.getByRole("dialog")).toContainText("Какая вершина самая высокая в Казахстане?");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(dictionaries.ru.testPage.sampleHint)).toBeVisible();
  await page.getByRole("link", { name: "Печать / PDF" }).click();
  await expect(page).toHaveURL(/\/print$/);
  await expect(page.getByText("Солнце — это планета.").first()).toBeVisible();
  await page.goto(`/tests/${ID}`);
  await expect(page.locator(".question-editor")).toHaveCount(6);
  await expect(page.getByText(dictionaries.ru.testPage.sampleHint)).toHaveCount(0);
});
