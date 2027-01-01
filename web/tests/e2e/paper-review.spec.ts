import { expect, test, type Page } from "@playwright/test";

// The error analysis of a test written on paper, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "44444444-4444-4444-8444-444444444444";
const NEW_ID = "55555555-5555-4555-8555-555555555555";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const choice = (id: string, question: string, skill_tag = "") => ({ id, type: "multiple_choice", question, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag });
const variant = (...questions: object[]) => ({ title: "Дроби", instructions: "", questions });
const wide = "Верно ли равенство $\\frac{1}{2}+\\frac{1}{3}+\\frac{1}{4}+\\frac{1}{5}+\\frac{1}{6}+\\frac{1}{7}+\\frac{1}{8}+\\frac{1}{9}+\\frac{1}{10}+\\frac{1}{11}=x$?";
const questions = [
  choice("q1", "Половина больше трети?", "Сравнение дробей"), choice("q2", wide, "Сложение дробей"),
  choice("q3", "Чтобы сравнить две дроби с разными знаменателями, их сначала приводят к общему знаменателю, а потом сравнивают только числители. Верно ли это для любых положительных дробей?", "Сравнение дробей"),
];
const variants = { "Variant A": variant(...questions), "Variant B": variant(choice("q1", "Треть больше четверти?", "Сравнение дробей")) };
const dictation = { "Variant A": variant({ id: "written-dictation", type: "dictation", dictation_mode: "dictation", question: "Напишите текст.", correct_answer: "Кот спит.", explanation: "", skill_tag: "" }) };
const work = { id: "a1", link_id: "l1", student_id: "a1", student_name: "Айгерим", student_email: null, variant_name: "Variant A", percentage: 100, submitted_at: "2026-10-26T09:00:00Z", integrity: null, answers: { q1: "да" }, result: { requires_manual_review: false, per_question: [{ id: "q1", skill_tag: "", score: 1 }] } };

async function open(page: Page, { of = variants as object, attempts = [] as object[], path = "?tab=results", locale = "ru" } = {}) {
  const sent: { url: string; body: unknown }[] = [];
  const state = { of };
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: [] } }));
  const row = { owner_id: teacher.id, topic: "Дроби", language: "russian", grade_level: "5", created_at: "2026-10-20T10:00:00Z" };
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { ...row, id: TEST_ID, title: "Дроби", status: "draft", variants: state.of } } }));
  await page.route(`**/api/tests/${NEW_ID}`, route => route.fulfill({ json: { test: { ...row, id: NEW_ID, title: "Работа над ошибками: Дроби", status: "draft", variants: { "Variant A": variant(questions[1]) } } } }));
  await page.route("**/api/tests/*/attempts?**", route => route.fulfill({ json: { attempts, summary: { count: attempts.length, graded_count: attempts.length, pending_review: 0, average: 100 }, page: 0, page_size: 50, total_pages: attempts.length, has_more: false } }));
  await page.route(`**/api/tests/${TEST_ID}/mistakes`, route => route.fulfill({ json: { id: NEW_ID } }));
  page.on("request", request => { if (request.method() !== "GET" && request.url().includes("/api/")) sent.push({ url: request.url(), body: request.postDataJSON() }); });
  await page.goto(`/tests/${TEST_ID}${path}`);
  return { sent, state };
}
const panel = (page: Page) => page.locator(".paper-review");
const toggle = (page: Page) => panel(page).getByRole("button", { name: "Анализ бумажной работы" });
const plus = (page: Page, n: number) => page.getByRole("button", { name: `Добавить ошибку, вопрос ${n}` });
const minus = (page: Page, n: number) => page.getByRole("button", { name: `Убрать ошибку, вопрос ${n}` });
const wrong = (page: Page, n: number) => page.getByRole("textbox", { name: `Сколько ошиблись, вопрос ${n}` });
const students = (page: Page) => page.getByLabel("Сколько учеников писали");
const hardest = (page: Page) => page.locator(".paper-result .item-stat > b");

test("a teacher with a phone enters the mistakes, a reload keeps them, and the board and a new test use them", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { sent } = await open(page);
  await expect(panel(page).getByRole("heading", { name: "Писали на бумаге?" })).toBeVisible();
  await toggle(page).click();
  await expect(page.locator(".paper-row")).toHaveCount(0);
  await students(page).fill("20");
  await expect(panel(page)).toContainText("Ошибок не отмечено");
  await expect(panel(page)).not.toContainText("Темы, начиная");
  await expect(panel(page).getByRole("button", { name: "Разобрать на доске" })).toHaveCount(0);

  await plus(page, 1).click({ clickCount: 3 });
  await minus(page, 1).click();
  await wrong(page, 2).fill("99"); // no more than the students
  await expect(wrong(page, 2)).toHaveValue("20");
  await wrong(page, 2).fill("15");
  await wrong(page, 3).fill("5");
  await expect(hardest(page)).toHaveText(["Вопрос 2", "Вопрос 3", "Вопрос 1"]);
  await expect(page.locator(".paper-result .item-stat").first()).toContainText("Справились: 5 из 20 (25%)");
  await expect(page.locator(".paper-result li")).toHaveText(["Сложение дробей25%", "Сравнение дробей83%"]);

  // The wide formula and the long text leave every control on the screen, large enough for a finger.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  for (const control of [minus(page, 2), wrong(page, 2), plus(page, 2)]) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }

  await page.reload();
  await toggle(page).click();
  await expect(students(page)).toHaveValue("20");
  await expect(hardest(page)).toHaveText(["Вопрос 2", "Вопрос 3", "Вопрос 1"]);
  // A new number of students is typed digit by digit: the counts come back whole.
  await students(page).fill("2");
  await expect(wrong(page, 2)).toHaveValue("2");
  await students(page).fill("25");
  await expect(wrong(page, 2)).toHaveValue("15");

  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  await expect(board).toContainText("Вариант A · Вопрос 2");
  await expect(board).toContainText("Решили в среднем на 40% (проверено: 25)");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Разобрать на доске" })).toBeFocused();
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "Составить тест на работу над ошибками" }).click();
  await expect(page).toHaveURL(new RegExp(`/tests/${NEW_ID}$`));
  expect(sent).toEqual([{ url: expect.stringContaining(`/api/tests/${TEST_ID}/mistakes`), body: { questions: ["q2", "q3", "q1"].map(id => ({ variant: "Variant A", id })) } }]);
});

test("variants are counted apart and summed up together, and clearing empties only one", async ({ page }) => {
  await open(page);
  await toggle(page).click();
  await students(page).fill("10");
  await wrong(page, 1).fill("2");
  await page.getByRole("button", { name: "Вариант B" }).click();
  await expect(students(page)).toHaveValue("");
  await students(page).fill("10");
  await wrong(page, 1).fill("9");
  await expect(panel(page)).toContainText("все варианты вместе");
  await expect(page.locator(".paper-result li")).toHaveText(["Сравнение дробей63%", "Сложение дробей100%"]);
  await expect(panel(page)).toContainText("В тест войдут 2 вопроса.");

  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Стереть числа" }).click();
  await expect(students(page)).toHaveValue("");
  await expect(students(page)).toBeFocused();
  await page.reload();
  await toggle(page).click();
  // The variant with numbers opens first.
  await expect(students(page)).toHaveValue("10");
  await expect(wrong(page, 1)).toHaveValue("2");
});

test("the count of an edited question is dropped, and the teacher is told", async ({ page }) => {
  const { state } = await open(page);
  await toggle(page).click();
  await students(page).fill("20");
  await wrong(page, 1).fill("7");
  await wrong(page, 3).fill("4");
  state.of = { "Variant A": variant({ ...questions[0], question: "Половина больше четверти?" }, questions[2]) };
  await page.reload();
  await toggle(page).click();
  const note = panel(page).getByText("После ввода чисел некоторые вопросы изменились", { exact: false });
  await expect(note).toBeVisible();
  await expect(wrong(page, 1)).toHaveValue("0");
  await expect(wrong(page, 2)).toHaveValue("4");
  await plus(page, 1).click();
  await expect(note).toBeVisible();
  await page.reload();
  await toggle(page).click();
  await expect(wrong(page, 1)).toHaveValue("1");
  await expect(note).toHaveCount(0);
});

test("the print page leads here, and with online results there is only a button", async ({ page }) => {
  await open(page, { attempts: [work], path: "/print" });
  await page.getByRole("link", { name: "Анализ бумажной работы" }).click();
  await expect(students(page)).toBeVisible();
  await expect(panel(page)).toBeInViewport();
  await expect(panel(page).getByRole("heading", { name: "Писали на бумаге?" })).toHaveCount(0);
  // The address asks for the analysis once: after that neither a return to the tab nor a reload opens it.
  await expect(page).toHaveURL(new RegExp(`/tests/${TEST_ID}\\?tab=results$`));
  await page.getByRole("button", { name: "Вопросы", exact: true }).click();
  await page.getByRole("button", { name: "Результаты", exact: true }).click();
  await expect(panel(page)).toHaveText("Анализ бумажной работы");
  await expect(page).toHaveURL(/\?tab=results$/);
  await page.reload();
  await expect(panel(page)).toHaveText("Анализ бумажной работы");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // Back still leads to the print page.
  await page.goBack();
  await expect(page).toHaveURL(/\/print$/);
});

test("the print page of a dictation does not offer the analysis", async ({ page }) => {
  await open(page, { of: dictation, path: "/print" });
  await expect(page.getByRole("link", { name: "Карточки" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Анализ бумажной работы" })).toHaveCount(0);
});

test("only the analysis is printed", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => undefined; });
  await open(page);
  await toggle(page).click();
  await students(page).fill("20");
  await wrong(page, 3).fill("5");
  await page.getByRole("button", { name: "Распечатать анализ" }).click();
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".progress-paper");
  await expect(paper).toBeVisible();
  await expect(paper).toContainText("Дроби · Анализ бумажной работы");
  await expect(paper.locator("ol")).toHaveCSS("column-count", "1");
  await expect(paper).toContainText("Справились: 15 из 20 (75%)");
  await expect(toggle(page)).toBeHidden();
});

test("a browser that keeps nothing says so, and a dictation has no such analysis", async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) { if (key.startsWith("mugalim_paper")) throw new Error("full"); set.call(this, key, value); };
  });
  const { state } = await open(page);
  await toggle(page).click();
  await students(page).fill("20");
  await expect(panel(page)).toContainText("не уходите с этой вкладки");
  await wrong(page, 1).fill("3");
  await expect(hardest(page)).toHaveText(["Вопрос 1"]);
  state.of = dictation;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Журнал" })).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});
