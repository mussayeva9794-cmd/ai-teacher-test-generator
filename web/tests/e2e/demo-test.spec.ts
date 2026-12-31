import { expect, test, type Page } from "@playwright/test";

// The public sample test: no account, no API, nothing stored.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const texts = {
  ru: { open: "Попробовать пример теста", title: "Тест глазами ученика", check: "Проверить", peak: "Хан-Тенгри", force: "Сила", newton: "ньютон", pressure: "Давление", pascal: "паскаль", energy: "Энергия", joule: "джоуль", mammals: ["Каспийский тюлень", "Летучая мышь"], full: "Верно: 4 из 4", begin: "Начать работу" },
  kk: { open: "Тест үлгісін байқап көру", title: "Оқушы тестті осылай көреді", check: "Тексеру", peak: "Хан Тәңірі", force: "Күш", newton: "ньютон", pressure: "Қысым", pascal: "паскаль", energy: "Энергия", joule: "джоуль", mammals: ["Каспий итбалығы", "Жарқанат"], full: "Дұрыс жауаптар: 4/4", begin: "Жұмысты бастау" },
  en: { open: "Try a sample test", title: "A test as students see it", check: "Check", peak: "Khan Tengri", force: "Force", newton: "newton", pressure: "Pressure", pascal: "pascal", energy: "Energy", joule: "joule", mammals: ["Caspian seal", "Bat"], full: "Correct: 4 of 4", begin: "Get started" },
};
type Locale = keyof typeof texts;

function watch(page: Page) {
  const sent: string[] = [], errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error" && /hydrat/i.test(message.text())) errors.push(message.text()); });
  page.on("request", request => {
    const url = new URL(request.url());
    if (request.method() !== "GET" || url.pathname.startsWith("/api/") || url.hostname.includes("supabase")) sent.push(`${request.method()} ${url}`);
  });
  return { sent, errors };
}
const useLanguage = (page: Page, locale: string) => page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

async function answerAll(page: Page, locale: Locale) {
  const l = texts[locale];
  await page.getByRole("radio", { name: l.peak }).check();
  await page.getByLabel(l.force).selectOption(l.newton);
  await page.getByLabel(l.pressure).selectOption(l.pascal);
  await page.getByLabel(l.energy).selectOption(l.joule);
  await page.locator(".problem-answer input").fill("7");
  for (const name of l.mammals) await page.getByRole("checkbox", { name }).check();
}

test("a visitor goes from the landing page to the sample, answers everything right and goes back", async ({ page }) => {
  const { sent, errors } = watch(page);
  await page.goto("/");
  await page.getByRole("link", { name: "Попробовать пример теста" }).click();
  await expect(page).toHaveURL(/\/demo$/);
  await expect(page).toHaveTitle("Пример теста | Mugalim AI");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тест глазами ученика");
  await expect(page.getByText("ответы не отправляются и не сохраняются")).toBeVisible();
  await expect(page.locator(".student-card")).toHaveCount(4);
  await expect(page.locator(".question-title .katex").first()).toBeVisible();
  const before = await page.evaluate(() => [JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie]);
  await answerAll(page, "ru");
  await expect(page.getByText("4 из 4 ответов")).toBeVisible();
  await page.getByRole("button", { name: "Проверить" }).click();
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Верно: 4 из 4");
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport();
  await expect(page.locator(".review-right")).toHaveCount(4);
  await expect(page.getByText("Без ответа")).toHaveCount(0);
  await expect(page.getByText("Силу измеряют в ньютонах")).toBeVisible();
  const begin = page.getByRole("link", { name: "Начать работу" });
  await expect(begin).toHaveAttribute("href", "/login?mode=signup");
  await expect(page.getByText("Учительский доступ выдаёт администратор школы")).toBeVisible();
  expect(await page.evaluate(() => [JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie])).toEqual(before);
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
  await page.goForward();
  await page.getByRole("heading", { name: "Тест глазами ученика" }).waitFor();
});

test("wrong, partly right and missing answers are told apart, and the test can be tried again", async ({ page }) => {
  const { sent, errors } = watch(page);
  await page.goto("/demo");
  await page.getByRole("radio", { name: "Белуха" }).check();
  await page.getByRole("checkbox", { name: "Каспийский тюлень" }).check();
  // Chosen and cleared again: still no answer.
  await page.getByLabel("Сила").selectOption("джоуль");
  await page.getByLabel("Сила").selectOption("");
  await page.locator(".problem-answer input").fill("7,0");
  await page.getByRole("button", { name: "Проверить" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Верно: 1 из 4");
  await expect(page.getByText("Без ответа: 1")).toBeVisible();
  const items = page.locator(".review-item");
  await expect(items.locator(".review-verdict")).toHaveText(["Неверно", "Без ответа", "Верно", "Частично верно"]);
  await expect(items.nth(0)).toContainText("Ваш ответ: Белуха");
  await expect(items.nth(0)).toContainText("Правильный ответ: Хан-Тенгри");
  await expect(items.nth(1)).toContainText("джоуль");
  await expect(items.nth(1)).not.toContainText("Ваш ответ");
  await expect(items.nth(3)).toContainText("Правильный ответ: Каспийский тюлень; Летучая мышь");

  await page.getByRole("button", { name: "Попробовать ещё раз" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Тест глазами ученика");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(page.getByText("0 из 4 ответов")).toBeVisible();
  await expect(page.locator("input:checked")).toHaveCount(0);
  await expect(page.locator(".problem-answer input")).toHaveValue("");
  await page.getByRole("button", { name: "Проверить" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Верно: 0 из 4");
  await expect(page.locator(".review-pending")).toHaveCount(4);
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

test("the sample works from the keyboard", async ({ page }) => {
  await page.goto("/demo");
  await page.getByRole("radio").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Хан-Тенгри" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Сила")).toBeFocused();
  for (let i = 0; i < 3; i += 1) await page.keyboard.press("Tab");
  await page.keyboard.type("7");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "Каспийский тюлень" })).toBeChecked();
  await page.getByRole("button", { name: "Проверить" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Верно: 2 из 4");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

test("switching the language keeps the answers and the result", async ({ page }) => {
  const { sent, errors } = watch(page);
  await page.goto("/demo");
  await answerAll(page, "ru");
  await page.getByLabel("Язык интерфейса").selectOption("kk");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.kk.title);
  await expect(page).toHaveTitle("Тест үлгісі | Mugalim AI");
  await expect(page.getByRole("radio", { name: "Хан Тәңірі" })).toBeChecked();
  await expect(page.getByLabel("Күш")).toHaveValue("ньютон");
  await page.getByRole("button", { name: "Тексеру" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.kk.full);
  await page.getByLabel("Интерфейс тілі").selectOption("en");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.en.full);
  await expect(page.locator(".review-right")).toHaveCount(4);
  await expect(page.locator("main")).not.toContainText(/[А-Яа-яЁё]/);
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

for (const locale of ["ru", "kk", "en"] as const) {
  test(`landing, sample and result fit a 360px phone (${locale})`, async ({ page }) => {
    const l = texts[locale];
    await page.setViewportSize({ width: 360, height: 740 });
    await useLanguage(page, locale);
    await page.goto("/");
    const open = page.getByRole("link", { name: l.open });
    const box = (await open.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    await fits(page);
    await open.click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(l.title);
    await fits(page);
    await answerAll(page, locale);
    await page.getByRole("button", { name: l.check }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(l.full);
    await fits(page);
    await page.getByRole("link", { name: l.begin }).click();
    await expect(page).toHaveURL(/\/login\?mode=signup$/);
  });
}

test("the landing page does not load the sample ahead of the click", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname === "/demo") asked.push(request.url()); });
  await page.goto("/");
  await page.getByRole("link", { name: "Попробовать пример теста" }).hover();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
});

test("a signed-in teacher can use the sample, and the begin button does not lose the session", async ({ page }) => {
  test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
  const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: { role: "teacher" } }));
  const { sent, errors } = watch(page);
  await page.goto("/demo");
  await answerAll(page, "ru");
  await page.getByRole("button", { name: "Проверить" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Верно: 4 из 4");
  expect(sent).toEqual([]);
  await page.getByRole("link", { name: "Начать работу" }).click();
  await expect(page.getByText("Вы уже вошли как t@example.com.")).toBeVisible();
  expect(errors).toEqual([]);
});
