import { expect, test, type Page } from "@playwright/test";

// A new test from the questions the class got wrong, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "44444444-4444-4444-8444-444444444444";
const NEW_ID = "55555555-5555-4555-8555-555555555555";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const choice = (id: string, question: string) => ({ id, type: "multiple_choice", question, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag: "" });
const variant = (questions: object[]) => ({ title: "Дроби", instructions: "", questions });
const variants = {
  "Variant A": variant([choice("q1", "Половина больше трети?"), choice("q2", "Две четверти — это половина?")]),
  "Variant B": variant([choice("q1", "Треть больше четверти?"), choice("q2", "Три трети — это целое?")]),
  "Variant C": variant([choice("q1", "Не сдавали")]), "Variant D": variant([choice("q1", "Не сдавали")]),
};
const dictation = { "Variant A": variant([{ id: "written-dictation", type: "dictation", dictation_mode: "dictation", question: "Напишите текст.", correct_answer: "Кот спит.", explanation: "", skill_tag: "" }]) };
const attempt = (id: string, name: string, variant_name: string, scores: Record<string, number>) => ({
  id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name, percentage: 50, submitted_at: "2026-10-26T09:00:00Z", integrity: null,
  answers: Object.fromEntries(Object.entries(scores).map(([key, score]) => [key, score ? "да" : "нет"])),
  result: { requires_manual_review: false, per_question: Object.entries(scores).map(([key, score]) => ({ id: key, skill_tag: "", score })) },
});
const works = [
  attempt("a1", "Айгерим", "Variant A", { q1: 1, q2: 0 }), attempt("a2", "Болат", "Variant A", { q1: 1, q2: 1 }),
  attempt("b1", "Дана", "Variant B", { q1: 0, q2: 1 }),
];

async function openAnalytics(page: Page, { of = variants as object, attempts = works, answers = [200] } = {}) {
  const requests: unknown[] = [];
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: [] } }));
  const row = { owner_id: teacher.id, topic: "Дроби", language: "russian", grade_level: "5", created_at: "2026-10-20T10:00:00Z" };
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { ...row, id: TEST_ID, title: "Дроби", status: "published", variants: of } } }));
  await page.route(`**/api/tests/${NEW_ID}`, route => route.fulfill({ json: { test: { ...row, id: NEW_ID, title: "Работа над ошибками: Дроби", status: "draft", variants: { "Variant A": variant([choice("mistake-1", "Треть больше четверти?")]) } } } }));
  await page.route(`**/api/tests/${NEW_ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts, summary: { count: attempts.length, graded_count: attempts.length, pending_review: 0, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.route(`**/api/tests/${TEST_ID}/mistakes`, async route => {
    const status = answers[Math.min(requests.push(route.request().postDataJSON()), answers.length) - 1];
    await new Promise(resolve => setTimeout(resolve, 300));
    await route.fulfill(status === 200 ? { json: { id: NEW_ID } } : { status, json: { error: "The test has changed. Refresh the page and try again." } });
  });
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await expect(page.locator(".heatmap")).toBeVisible();
  return requests;
}
const create = (page: Page) => page.getByRole("button", { name: "Составить тест на работу над ошибками" });

test("the mistakes of all variants become one new draft, once, and it opens for editing", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const requests = await openAnalytics(page);
  await expect(page.getByText("В тест войдут 2 вопроса.")).toBeVisible();
  await expect(page.getByLabel("Сколько вопросов")).toHaveCount(0);
  // The button is about the whole class: another variant on the screen changes nothing.
  await page.getByRole("button", { name: "Вариант B" }).click();
  await expect(page.getByText("В тест войдут 2 вопроса.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await create(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(create(page)).toBeDisabled();
  await expect(page).toHaveURL(new RegExp(`/tests/${NEW_ID}$`));
  await expect(page.getByRole("heading", { name: "Работа над ошибками: Дроби" })).toBeVisible();
  await expect(page.locator("textarea").first()).toHaveValue("Треть больше четверти?");
  await expect(page.getByRole("button", { name: "Опубликовать" })).toBeEnabled();
  expect(requests).toEqual([{ questions: [{ variant: "Variant B", id: "q1" }, { variant: "Variant A", id: "q2" }] }]);
});

// Twelve questions nobody solved in variant A and one half-solved in B.
const longTest = { ...variants, "Variant A": variant(Array.from({ length: 12 }, (_, i) => choice(`q${i + 1}`, `Задание ${i + 1}`))) };
const longWorks = [
  attempt("a1", "Айгерим", "Variant A", Object.fromEntries(longTest["Variant A"].questions.map((_, i) => [`q${i + 1}`, 0]))),
  attempt("b1", "Дана", "Variant B", { q1: 0, q2: 1 }), attempt("b2", "Ерлан", "Variant B", { q1: 1, q2: 1 }),
];
for (const [choose, sent] of [[null, 10], ["5", 5], ["Все (13)", 13]] as const) test(`the teacher sets the length: ${choose ?? "by default"} sends ${sent}`, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const requests = await openAnalytics(page, { of: longTest, attempts: longWorks });
  const count = page.getByLabel("Сколько вопросов");
  await expect(count.locator("option")).toHaveText(["5", "10", "Все (13)"]);
  await expect(count).toHaveValue("10");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  if (choose) await count.selectOption(choose);
  await create(page).click();
  await expect(page).toHaveURL(new RegExp(NEW_ID));
  const hardest = Array.from({ length: 12 }, (_, i) => ({ variant: "Variant A", id: `q${i + 1}` }));
  expect(requests).toEqual([{ questions: [...hardest, { variant: "Variant B", id: "q1" }].slice(0, sent) }]);
});

test("the chosen length is kept while the variant on the screen has no works for a moment", async ({ page }) => {
  await openAnalytics(page, { of: longTest, attempts: longWorks });
  const count = page.getByLabel("Сколько вопросов"), report = page.getByRole("button", { name: "Анализ работы", exact: true });
  await count.selectOption("5");
  await page.getByRole("button", { name: "Вариант B" }).click();
  // The report loads the results again, for the analytics too.
  let attempts = longWorks.slice(0, 1);
  await page.route(`**/api/tests/${TEST_ID}/attempts?all=true`, route => route.fulfill({ json: { attempts } }));
  await report.click();
  await expect(page.getByText("По этому варианту ещё никто не сдал работу.")).toBeVisible();
  await expect(count).toHaveCount(0);
  attempts = longWorks;
  await report.click();
  await report.click();
  await expect(count).toHaveValue("5");
});

test("a refusal is shown on the same page and the teacher can try again", async ({ page }) => {
  const requests = await openAnalytics(page, { answers: [409, 200] });
  await create(page).click();
  await expect(page.locator(".page-notice")).toContainText("Тест изменился. Обновите страницу и попробуйте ещё раз.");
  await expect(page).toHaveURL(new RegExp(TEST_ID));
  await create(page).click();
  await expect(page).toHaveURL(new RegExp(NEW_ID));
  expect(requests).toHaveLength(2);
});

test("without mistakes or for a dictation there is no button", async ({ page }) => {
  await openAnalytics(page, { attempts: [works[1]] });
  await expect(create(page)).toHaveCount(0);
  await page.unrouteAll();
  await openAnalytics(page, { of: dictation, attempts: [attempt("a1", "Айгерим", "Variant A", { "written-dictation": 0 })] });
  await expect(create(page)).toHaveCount(0);
});
