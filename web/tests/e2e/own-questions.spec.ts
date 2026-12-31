import { expect, test, type Page } from "@playwright/test";
import { ownVariant } from "../../lib/paste-questions";

// A test from the teacher's own questions, without AI, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "66666666-6666-4666-8666-666666666666";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const good = "1. Столица Казахстана?\nA) Алматы\n*B) Астана\nC) Шымкент\n\n2. Какие числа чётные?\nA) 2\nB) 3\nC) 4\nОтвет: A, C";
const bad = "\n\n3. Сколько будет 2 + 2?\nA) 3\nB) 4";

/** `answers`: the statuses of the create requests, in order. */
async function signIn(page: Page, answers = [200]) {
  const posts: Record<string, string>[] = [];
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests", route => {
    const status = answers[Math.min(posts.push(route.request().postDataJSON()), answers.length) - 1];
    return route.fulfill(status === 200 ? { json: { id: TEST_ID } } : { status, json: { error: "Could not save the work." } });
  });
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: posts.at(-1)!.title, topic: "", language: posts.at(-1)!.language, grade_level: "", status: "draft", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": ownVariant(posts.at(-1)!.title, posts.at(-1)!.text) } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  return posts;
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const createButton = (page: Page) => page.getByRole("button", { name: "Создать тест", exact: true });

test("ready questions become a test that opens in the editor; an error keeps the text", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts = await signIn(page, [503, 200]);
  await page.goto("/create");
  await expect(page.getByRole("link", { name: "Диктант или эссе без ИИ" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Из своих вопросов (без ИИ)" }).click();
  await expect(page.getByRole("heading", { name: "Тест из готовых вопросов" })).toBeVisible();
  await expect(createButton(page)).toBeDisabled();
  await page.getByLabel("Название").fill("Повторение");
  const field = page.getByLabel("Текст с вопросами"), panel = page.locator(".paste-questions");
  await field.fill("Просто текст");
  await expect(panel.getByRole("status")).toHaveText("Распознано 0 вопросов. Не распознано: 1 фрагмент. Исправьте текст.");
  await expect(createButton(page)).toBeDisabled();
  await field.fill(good);
  await expect(panel.locator("ol ul li")).toHaveText(["Алматы", "Астана Правильный ответ", "Шымкент", "2 Правильный ответ", "3", "4 Правильный ответ"]);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await createButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось создать тест. Вставленный текст остался на странице, попробуйте ещё раз." })).toBeVisible();
  await expect(field).toHaveValue(good);
  await expect(page.getByLabel("Название")).toHaveValue("Повторение");
  await createButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/tests/${TEST_ID}$`));
  await expect(page.locator(".question-editor")).toHaveCount(2);
  await expect(page.locator(".question-editor.has-problem")).toHaveCount(0);
  await expect(page.getByText("Проверьте формулировки и ответы до отправки ученикам.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Опубликовать" })).toBeEnabled();
  await page.getByRole("button", { name: "Посмотреть как ученик" }).click();
  await expect(page.locator(".student-preview .page-head .eyebrow")).toHaveText("Вариант A");
  await page.goto("/create/own");
  await expect(createButton(page)).toBeVisible();
  expect(await page.evaluate(() => Object.keys(window.sessionStorage).filter(key => key.startsWith("mugalim_own")).map(key => JSON.parse(window.sessionStorage.getItem(key)!).text))).not.toContain(good);
  await expect(field).toHaveValue("");
  expect(posts).toEqual(Array(2).fill({ kind: "own", title: "Повторение", language: "russian", gradeLevel: "", text: good }));
});

test("unrecognised text is left out only with the teacher's consent, and questions over the limit are named honestly", async ({ page }) => {
  const posts = await signIn(page);
  await page.goto("/create/own");
  await page.getByLabel("Название").fill("Повторение");
  const field = page.getByLabel("Текст с вопросами");
  await field.fill(good + bad);
  await expect(page.locator(".paste-questions .error li")).toHaveText("3. Сколько будет 2 + 2?Отметьте хотя бы один правильный ответ.");
  const asked: string[] = [];
  let agree = false;
  page.on("dialog", dialog => { asked.push(dialog.message()); return agree ? dialog.accept() : dialog.dismiss(); });
  await createButton(page).click();
  expect(asked).toEqual(["Не распознано: 1 фрагмент. В тест войдут только распознанные вопросы. Создать тест?"]);
  await expect(page).toHaveURL(/\/create\/own$/);
  await expect(field).toHaveValue(good + bad);
  await field.fill(Array.from({ length: 52 }, (_, i) => `${i + 1}. Вопрос?\n*A) да\nB) нет`).join("\n\n"));
  await expect(page.locator(".paste-questions").getByRole("status")).toHaveText("Распознано 50 вопросов. Ещё 2 вопроса не поместятся: в варианте теста не больше 50 вопросов.");
  await createButton(page).click();
  expect(asked[1]).toBe("В тест войдут только первые 50 вопросов, ещё 2 не поместятся. Создать тест?");
  expect(posts).toHaveLength(0);
  agree = true;
  await createButton(page).click();
  await expect(page).toHaveURL(new RegExp(TEST_ID));
  expect(posts).toHaveLength(1);
});

test("the draft comes back after Back, a link and a reload, only to its teacher, and signing out drops it", async ({ page }) => {
  await signIn(page);
  await page.goto("/create");
  await page.getByRole("link", { name: "Из своих вопросов (без ИИ)" }).click();
  const field = page.getByLabel("Текст с вопросами"), title = page.getByLabel("Название"), language = page.locator("main select, form select").first();
  await title.fill("Повторение");
  await language.selectOption("kazakh");
  await page.getByLabel("Класс", { exact: true }).fill("7 класс");
  await field.fill(good + bad);
  const asked: string[] = [];
  let agree = true;
  page.on("dialog", dialog => { if (dialog.type() === "confirm") asked.push(dialog.message()); return agree ? dialog.accept() : dialog.dismiss(); });
  const restored = async () => {
    await expect(field).toHaveValue(good + bad);
    await expect(title).toHaveValue("Повторение");
    await expect(language).toHaveValue("kazakh");
    await expect(page.getByLabel("Класс", { exact: true })).toHaveValue("7 класс");
  };
  await page.goBack();
  await expect(page).toHaveURL(/\/create$/);
  await page.goForward();
  await restored();
  await page.getByRole("link", { name: "Создать тест с ИИ" }).click();
  await page.getByRole("link", { name: "Из своих вопросов (без ИИ)" }).click();
  await restored();
  await page.reload();
  await restored();
  expect(asked).toEqual([]);

  // Another teacher in the same tab.
  await page.evaluate(() => { const key = "mugalim_own_questions"; window.sessionStorage.setItem(key, window.sessionStorage.getItem(key)!.replace("teacher-1", "teacher-2")); });
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.sessionStorage.getItem("mugalim_own_questions"))).toContain("teacher-1");
  await expect(field).toHaveValue("");

  await field.fill(good);
  agree = false;
  await page.getByRole("button", { name: "Выйти" }).click();
  expect(asked).toEqual(["Вставленные вопросы не сохранены. Уйти со страницы?"]);
  await expect(field).toHaveValue(good);
  agree = true;
  await page.getByRole("button", { name: "Выйти" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await page.evaluate(() => window.sessionStorage.getItem("mugalim_own_questions"))).toBeNull();
});

test("when the browser cannot keep the draft, leaving asks first", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
  await page.goto("/create/own");
  await page.getByLabel("Текст с вопросами").fill(good);
  const asked: string[] = [];
  page.on("dialog", dialog => { asked.push(dialog.message()); return dialog.dismiss(); });
  await page.getByRole("link", { name: "Классы" }).click();
  expect(asked).toEqual(["Вставленные вопросы не сохранены. Уйти со страницы?"]);
  await expect(page).toHaveURL(/\/create\/own$/);
});

test("students see no empty topic in the test, before full screen and in their list", async ({ page }) => {
  await signIn(page);
  let waiting = false;
  const head = { submitted: false, title: "Повторение", topic: "", variant_name: "Variant A", server_now: new Date().toISOString() };
  const { correct_answer: _answer, ...question } = ownVariant("Повторение", good)!.questions[0];
  await page.route(url => url.pathname === "/api/share/own-token", route => route.fulfill({ json: waiting ? { ...head, awaiting_fullscreen: true } : {
    ...head, variant: { instructions: "", questions: [question] }, settings: { one_question_at_a_time: true, reveal_score: false, strict_mode: false }, answers: {}, closes_at: null, saved_at: head.server_now, expired: false,
  } }));
  await page.goto("/s/own-token");
  await expect(page.getByText("Столица Казахстана?")).toBeVisible();
  await expect(page.locator(".page-head .eyebrow")).toHaveText("Вариант A");
  waiting = true;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Тест проходит в полноэкранном режиме" })).toBeVisible();
  await expect(page.locator(".page-head .eyebrow")).toHaveText("Вариант A");
  await page.route("**/api/my/attempts**", route => route.fulfill({ json: { attempts: [{ id: "a1", title: "Повторение", topic: "", submitted_at: "2026-10-20T10:00:00Z", score: { state: "hidden" }, href: null }] } }));
  await page.goto("/my");
  await expect(page.locator(".my-list .eyebrow")).toHaveText("Тест");
});

test("a new test starts in the interface language, and the teacher's choice stays", async ({ page, context, baseURL }) => {
  await signIn(page);
  const problems: string[] = [];
  page.on("pageerror", error => problems.push(error.message));
  page.on("console", message => { if (/hydrat|#418|#423|#425/i.test(message.text())) problems.push(message.text()); });
  await context.addCookies([{ name: "mugalim_lang", value: "kk", url: baseURL! }]);
  for (const path of ["/create", "/create/written", "/create/own"]) {
    await page.goto(path);
    const language = page.locator("select").filter({ has: page.locator('option[value="kazakh"]') });
    const locale = page.locator(".topbar select");
    await expect(language).toHaveValue("kazakh");
    await locale.selectOption("en");
    await expect(language).toHaveValue("english");
    await language.selectOption("russian");
    await locale.selectOption("kk");
    await expect(page.locator("html")).toHaveAttribute("lang", "kk");
    await expect(language).toHaveValue("russian");
  }
  expect(problems).toEqual([]);
});
