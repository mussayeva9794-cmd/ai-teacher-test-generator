import { expect, test, type Page } from "@playwright/test";

// The teacher's preview of a test as students see it, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "Секретное пояснение", skill_tag: "секретный навык", correct_answer: "" };
const everyType = [
  { ...base, id: "choice", type: "multiple_choice", question: "Чему равно $\\frac{1}{2} + \\frac{1}{2}$?", options: ["1", "2"], correct_answer: "1" },
  { ...base, id: "many", type: "multiple_select", question: "Отметьте простые числа", options: ["2", "3", "4"], correct_answers: ["2", "3"] },
  { ...base, id: "short", type: "short_answer", question: "Столица Казахстана?", correct_answer: "Секретная Астана" },
  { ...base, id: "pairs", type: "matching", question: "Сопоставьте", pairs: [{ left: "Абай", right: "поэт" }, { left: "Каныш Сатпаев", right: "геолог" }] },
  { ...base, id: "order", type: "ordering", question: "Расставьте по порядку", items: ["зерно", "росток", "колос"] },
  { ...base, id: "number", type: "problem", question: "Тело едет {v} м/с в течение {t} с. Найдите путь.", formula: "v*t", unit: "м", variables: [{ name: "v", min: 5, max: 20 }, { name: "t", min: 2, max: 10 }], tolerance: 1, answer_kind: "number" },
  { ...base, id: "formula", type: "problem", question: "Упростите: 2x + 3x", formula: "5*x", variables: [], answer_kind: "expression" },
];
const written = [
  { ...base, id: "copy", type: "dictation", dictation_mode: "copy", question: "Спишите текст.", correct_answer: "Наступила золотая осень." },
  { ...base, id: "dictation", type: "dictation", dictation_mode: "dictation", question: "Напишите под диктовку.", correct_answer: "Секретный диктант." },
  { ...base, id: "essay", type: "essay", question: "Моё лето", correct_answer: "Секретные заметки", criteria: [{ name: "Содержание", points: 5 }], min_words: 50 },
];
const wrap = (questions: object[]) => ({ title: "Проверка", instructions: "Отвечайте сами.", questions });

async function openTest(page: Page, variants: Record<string, object>, locale = "ru") {
  const writes: string[] = [], errors: string[] = [];
  let requests = 0;
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    if (request.method() !== "GET") writes.push(`${request.method()} ${request.url()}`);
    if (new URL(request.url()).pathname.startsWith("/api/")) requests += 1;
  });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/**", route => route.fulfill({ status: 404, json: { error: "Not mocked" } }));
  await page.route("**/api/tests", route => route.fulfill({ json: { tests: [{ id: "t1", title: "Осенняя проверка", topic: "Повторение", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants }] } }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", title: "Осенняя проверка", topic: "Повторение", language: "russian", grade_level: "", status: "published", variants } } }));
  await page.route("**/api/tests/t1/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/tests/t1/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } }));
  const loaded = page.waitForResponse("**/api/classes");
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.goto("/tests/t1");
  await loaded;
  return { writes, errors, requests: () => requests };
}
const opener = (page: Page) => page.getByRole("button", { name: "Посмотреть как ученик" });
const preview = (page: Page) => page.getByRole("dialog", { name: "Посмотреть как ученик" });

test("a teacher tries every kind of question with unsaved edits and nothing is sent", async ({ page }) => {
  const seen = await openTest(page, { "Variant A": wrap(everyType), "Variant B": wrap(written) });
  await page.getByLabel("Формулировка").nth(2).fill("Главный город страны?");
  const before = seen.requests();
  await opener(page).click();
  const dialog = preview(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("ничего не сохраняется и не отправляется");
  await expect(dialog.getByRole("heading", { name: "Осенняя проверка" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Главный город страны?" })).toBeVisible();
  await expect(dialog.locator(".question-title .katex").first()).toBeVisible();
  await expect(dialog.locator(".student-card")).toHaveCount(7);
  await expect(dialog).toContainText(/Тело едет \d+ м\/с в течение \d+ с/);
  await expect(dialog).not.toContainText(/секретн/i);
  await expect(dialog.locator(".order-list li > span")).not.toHaveText(["зерно", "росток", "колос"]);

  await dialog.getByRole("radio", { name: "1" }).check();
  await dialog.getByRole("checkbox", { name: "3" }).check();
  await dialog.getByLabel("Ваш ответ").first().fill("Астана");
  await dialog.getByLabel("Абай").selectOption("поэт");
  const [first, second] = await dialog.locator(".order-list li > span").allInnerTexts();
  await dialog.locator(".order-list li").first().getByRole("button").last().click();
  await expect(dialog.locator(".order-list li > span").first()).toHaveText(second);
  await expect(dialog.locator(".order-list li > span").nth(1)).toHaveText(first);
  await dialog.locator(".problem-answer input").fill("96");
  await page.waitForFunction(() => Boolean(customElements.get("math-field")));
  await dialog.locator("math-field").click();
  await page.waitForTimeout(400); // the field hands focus to its inner editor a moment later
  await page.keyboard.type("5x");
  await expect(dialog).toContainText("7 из 7 ответов");

  // Escape works from inside the formula field too; the edit is still there and still unsaved.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
  await expect(page.getByLabel("Формулировка").nth(2)).toHaveValue("Главный город страны?");
  await expect(page.getByText("Есть несохранённые изменения")).toBeVisible();

  // A new opening starts clean.
  await opener(page).click();
  await expect(dialog).toContainText("0 из 7 ответов");
  expect(seen.requests()).toBe(before);
  expect(seen.writes).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("the preview opens on the chosen variant, switches inside and closes by its button", async ({ page }) => {
  const seen = await openTest(page, { "Variant A": wrap(everyType), "Variant B": wrap(written) });
  await page.getByRole("button", { name: "Вариант B" }).click();
  await opener(page).click();
  const dialog = preview(page);
  const tab = (letter: string) => dialog.getByRole("button", { name: `Вариант ${letter}` });
  await expect(tab("B")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".copy-text")).toHaveText("Наступила золотая осень.");
  await expect(dialog).not.toContainText(/секретн/i);
  await dialog.locator(".written-answer").last().fill("Летом я читал");
  await expect(dialog).toContainText("1 из 3 ответов");
  await tab("A").click();
  await expect(tab("A")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".student-card")).toHaveCount(7);
  await expect(dialog).toContainText("0 из 7 ответов");
  await dialog.getByRole("button", { name: "Закрыть" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
  // The page stays on the variant being edited.
  await expect(page.getByLabel("Формулировка").first()).toHaveValue("Спишите текст.");
  expect(seen.writes).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test("focus stays in the preview and the page behind neither scrolls nor answers", async ({ page }) => {
  await openTest(page, { "Variant A": wrap(everyType) });
  await opener(page).click();
  const dialog = preview(page);
  await expect(dialog).toBeFocused();
  await expect(dialog.locator(".review-tabs")).toHaveCount(0);
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest(".student-preview")))).toBe(true);
  }
  await page.mouse.move(400, 400);
  const top = await page.evaluate(() => window.scrollY);
  await page.mouse.wheel(0, 6000);
  await expect.poll(() => dialog.evaluate(element => element.scrollTop)).toBeGreaterThan(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(top);
  // Closing is always at hand.
  await expect(dialog.getByRole("button", { name: "Закрыть" })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await page.getByLabel("Название теста").fill("Страница снова доступна");
  await expect(page.locator("[inert]")).toHaveCount(0);
});

test("questions still being written open without a crash", async ({ page }) => {
  const blank = { ...base, explanation: "", skill_tag: "", question: "" };
  const seen = await openTest(page, { "Variant A": wrap([
    { ...blank, id: "a", type: "multiple_choice", options: ["", "", "", ""] },
    { ...blank, id: "b", type: "multiple_select", options: ["", "", ""], correct_answers: [] },
    { ...blank, id: "c", type: "ordering", items: ["", "", ""] },
    { ...blank, id: "d", type: "matching", pairs: [{ left: "", right: "" }, { left: "", right: "" }] },
    { ...blank, id: "e", type: "problem", question: "Путь $s = {v", formula: "", variables: [{ name: "v", min: 5, max: 1 }] },
    { ...blank, id: "f", type: "short_answer" },
  ]), "Variant B": wrap([]) });
  for (const type of ["essay", "dictation"]) {
    await page.getByLabel("Тип нового вопроса").selectOption(type);
    await page.getByRole("button", { name: "Добавить вопрос" }).click();
  }
  await opener(page).click();
  await expect(preview(page).locator(".student-card")).toHaveCount(8);
  await page.keyboard.press("Escape");
  // With no questions there is nothing to show.
  await page.getByRole("button", { name: "Вариант B" }).click();
  await expect(opener(page)).toBeDisabled();
  expect(seen.errors).toEqual([]);
});

/** Comes to the test from another page of the site, so that Back has somewhere to go, and opens the preview over an unsaved title. */
async function openFromClasses(page: Page) {
  const seen = await openTest(page, { "Variant A": wrap(everyType) });
  await page.goto("/classes");
  await page.getByRole("link", { name: "Тесты", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.evaluate(() => { (window as unknown as { sameDocument: boolean }).sameDocument = true; });
  await page.getByRole("link", { name: /Осенняя проверка/ }).first().click();
  await expect(page).toHaveURL(/\/tests\/t1$/);
  await page.getByLabel("Название теста").fill("Новое название");
  await opener(page).click();
  await expect(preview(page)).toBeFocused();
  return seen;
}
const keptEdits = async (page: Page) => {
  await expect(preview(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/tests\/t1$/);
  await expect(page.getByLabel("Название теста")).toHaveValue("Новое название");
  await expect(page.locator("[inert]")).toHaveCount(0);
};

test("Back closes the preview and keeps the edits; Forward opens it again", async ({ page }) => {
  const seen = await openFromClasses(page);
  const top = await page.evaluate(() => window.scrollY);
  await page.goBack();
  await keptEdits(page);
  await expect(opener(page)).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(top);

  await page.goForward();
  await expect(preview(page).getByRole("heading", { name: "Новое название" })).toBeVisible();
  await page.keyboard.press("Escape");
  await keptEdits(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard$/);
  // All of it happened without the browser loading the page anew.
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument)).toBe(true);
  expect(seen.errors).toEqual([]);
});

for (const how of ["button", "double click", "Escape", "double Escape"]) {
  test(`closed by ${how}, the preview leaves no step behind in the history`, async ({ page }) => {
    await openFromClasses(page);
    await preview(page).evaluate((dialog, kind) => {
      const close = [...dialog.querySelectorAll<HTMLButtonElement>(".topbar button")].at(-1)!;
      // Both presses come before the browser has gone back.
      for (let i = 0; i < (kind.startsWith("double") ? 2 : 1); i++) {
        if (kind.endsWith("Escape")) window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); else close.click();
      }
    }, how);
    await keptEdits(page);
    await page.waitForTimeout(300); // a second step back would show by now
    await keptEdits(page);
    // Opening and closing again adds nothing either.
    await opener(page).dblclick();
    await expect(preview(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await keptEdits(page);
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
}

test("a page reloaded with the preview open still closes it with one Back", async ({ page }) => {
  await openTest(page, { "Variant A": wrap(everyType) });
  await opener(page).click();
  await expect(preview(page)).toBeVisible();
  await page.reload();
  await expect(preview(page)).toBeFocused();
  await page.goBack();
  await expect(preview(page)).toHaveCount(0);
  await expect(page.getByLabel("Название теста")).toHaveValue("Осенняя проверка");
});

test("a teacher sees the Kazakh letter keys that students of a Kazakh test get", async ({ page }) => {
  await openTest(page, { "Variant A": wrap([{ ...base, id: "short", type: "short_answer", question: "Қазақстанның астанасы қай қала?" }]), "Variant B": wrap(everyType) });
  await opener(page).click();
  const keys = preview(page).getByRole("toolbar", { name: "Казахские буквы" });
  await keys.getByRole("button", { name: "Буква қ" }).click();
  await expect(preview(page).getByLabel("Ваш ответ")).toHaveValue("қ");
  await preview(page).getByRole("button", { name: "Вариант B" }).click();
  await expect(preview(page).locator(".student-card")).toHaveCount(7);
  await expect(keys).toHaveCount(0);
});

for (const [locale, name, close] of [["ru", "Посмотреть как ученик", "Закрыть"], ["kk", "Оқушы көзімен көру", "Жабу"], ["en", "Preview as student", "Close"]]) {
  test(`the preview fits a 360px phone (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const questions = [...everyType, ...written, { ...base, id: "long", type: "matching", question: "Слово".repeat(30), pairs: [{ left: "Достопримечательность".repeat(3), right: "x".repeat(60) }, { left: "Б", right: "б" }] }];
    await openTest(page, { "Variant A": wrap(questions), "Variant B": wrap(written), "Variant C": wrap(written), "Variant D": wrap(written) }, locale);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole("button", { name }).click();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog.locator(".student-card")).toHaveCount(11);
    expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    await expect(dialog.getByRole("button", { name: close })).toBeInViewport({ ratio: 1 });
    for (const button of await dialog.locator(".topbar button, .review-tabs button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  });
}

test.describe("on a touch screen", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test("the formula keyboard works over the preview and leaves with it", async ({ page }) => {
    await openTest(page, { "Variant A": wrap(everyType) });
    await opener(page).click();
    const dialog = preview(page);
    await page.waitForFunction(() => Boolean(customElements.get("math-field")));
    const field = dialog.locator("math-field");
    await field.click();
    const keyboard = page.locator(".ML__keyboard.is-visible .MLK__plate");
    await expect(keyboard).toBeVisible();
    await page.waitForTimeout(500); // the keyboard slides in
    await dialog.evaluate(element => element.scrollTo(0, element.scrollHeight));
    const box = (await field.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual((await keyboard.boundingBox())!.y);
    await page.locator(".ML__keyboard .MLK__keycap", { hasText: "7" }).filter({ visible: true }).first().click();
    await expect(dialog).toContainText("1 из 7 ответов");
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(keyboard).toHaveCount(0);
  });
});
