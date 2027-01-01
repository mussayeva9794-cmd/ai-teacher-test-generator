import { expect, test, type Page } from "@playwright/test";

// Classes side by side in the analytics of one test, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "44444444-4444-4444-8444-444444444444";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const texts = ["Сколько будет $\\frac{1}{2} + \\frac{1}{4}$?", "Найдите 20% от числа 150", "Какая дробь больше: 3/5 или 5/8?", "Сумма углов треугольника равна…"];
const variant = { title: "Дроби", instructions: "", questions: texts.map((question, i) => ({ id: `q${i + 1}`, type: "multiple_choice", question, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag: "" })) };
const variants = { "Variant A": variant };

/** n works of a class; right[i] of them have question i right. */
const group = (link: string, n: number, right: number[], variant_name = "Variant A") => Array.from({ length: n }, (_, k) => {
  const scores = right.map(count => Number(k < count));
  return {
    id: `${link}-${k}`, link_id: link, student_id: `${link}-${k}`, student_name: `Ученик ${k + 1}`, student_email: null, variant_name, submitted_at: "2026-10-26T09:00:00Z", integrity: null, answers: {},
    percentage: scores.reduce((a, b) => a + b, 0) / scores.length * 100, result: { requires_manual_review: false, per_question: scores.map((score, i) => ({ id: `q${i + 1}`, skill_tag: "", score })) },
  };
});
const two = [...group("7А", 24, [22, 9, 20, 23]), ...group("7Ә", 22, [8, 7, 19, 21])];
const LONG = "7Б математика и информатика, вторая подгруппа, каб";
const five = [...two, ...group(LONG, 21, [20, 6, 8, 19]), ...group("7В", 3, [1, 1, 3, 3]), ...group("7Г (қазақ сыныбы)", 18, [16, 5, 16, 8])];

async function openAnalytics(page: Page, attempts: ReturnType<typeof group>, { width = 360, locale = "ru", classesFail = false, tests = variants as object } = {}) {
  await page.setViewportSize({ width, height: 800 });
  const ids = [...new Set(attempts.map(row => row.link_id))];
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => classesFail ? route.fulfill({ status: 503, json: { error: "x" } }) : route.fulfill({ json: { classes: ids.map(id => ({ id: `class ${id}`, name: id, is_active: true, created_at: "2026-09-01T09:00:00Z", web_class_members: [] })) } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: ids.map(id => ({ id, class_id: `class ${id}`, token: id, url: "http://localhost/t/x", variant_name: "Variant A", is_active: true, settings: { allowed_students: [], deadline_at: null, timer_minutes: 0 }, created_at: "2026-10-20T10:00:00Z" })) } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { owner_id: teacher.id, topic: "Дроби", language: "russian", grade_level: "7", created_at: "2026-10-20T10:00:00Z", id: TEST_ID, title: "Дроби", status: "published", variants: tests } } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts, summary: { count: attempts.length, graded_count: attempts.length, pending_review: 0, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await page.locator(".kpi-row + .panel, .kpi-row ~ .panel").locator("button[aria-expanded]").first().click();
  await expect(page.locator(".heatmap")).toBeVisible();
}
const block = (page: Page) => page.locator(".class-compare");
const fits = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await block(page).evaluate(node => [node, ...node.querySelectorAll("*")].filter(item => !item.closest(".katex, .sr-only") && item.getBoundingClientRect().right > window.innerWidth).length)).toBe(0);
};
const shot = (page: Page, name: string) => process.env.SHOTS ? block(page).screenshot({ path: `${process.env.SHOTS}/compare-${name}.png` }) : null;

test("two classes: averages, the questions where they differ and what is hard for both", async ({ page }) => {
  await openAnalytics(page, two);
  const compare = page.getByRole("region", { name: "Сравнение классов" });
  await expect(compare.getByRole("row")).toHaveText(["КлассРаботСредний результат", "7А2477.08%", "7Ә2262.5%"]);
  const items = compare.locator(":scope > div > .item-stat");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("Вопрос 1");
  await expect(items.first().locator("li")).toHaveText(["7А: 92%", "7Ә: 36%"]);
  await expect(items.first()).toContainText("Разобрать ещё раз: 7Ә");
  await expect(compare.getByRole("heading", { name: "Трудно всем: меньше 50% в каждом классе" })).toBeVisible();
  await expect(items.last().locator("li")).toHaveText(["7А: 38%", "7Ә: 32%"]);
  await fits(page);
  await shot(page, "ru-360-2");
  const all = compare.getByText("Все общие вопросы по классам (4)");
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(compare.locator("details .item-stat")).toHaveCount(4);
  await expect(compare.locator("details")).toContainText("для двух классов по 25 работ — от 30 процентных пунктов");
  await fits(page);
});

test("five classes with a long name fit a phone, and the smallest one is not judged", async ({ page }) => {
  await openAnalytics(page, five);
  await expect(block(page).locator("tbody tr")).toHaveCount(5);
  const first = block(page).locator(":scope > div > .item-stat").first();
  await expect(first).toContainText("7В: 33% (мало ответов для вывода: 3)");
  await expect(first).toContainText("Разобрать ещё раз: 7Ә");
  await block(page).locator("summary").click();
  await fits(page);
  await block(page).locator("summary").click();
  await shot(page, "ru-360-5");
  await page.setViewportSize({ width: 1280, height: 800 });
  await fits(page);
  await shot(page, "ru-1280");
});

test("in Kazakh", async ({ page }) => {
  await openAnalytics(page, two, { locale: "kk" });
  await expect(block(page).getByRole("heading").first()).toHaveText("Сыныптарды салыстыру");
  await expect(block(page)).toContainText("Мына сыныппен қайта талдаңыз: 7Ә");
  await fits(page);
  await shot(page, "kk-360");
});

test("only the five biggest differences stand open, and a claim about all classes is about those that had the question", async ({ page }) => {
  const many = { ...variant, questions: Array.from({ length: 8 }, (_, i) => ({ ...variant.questions[1], id: `q${i + 1}`, question: `Вопрос на тему ${i + 1}` })) };
  const other = { ...many, questions: many.questions.map(question => ({ ...question, question: `Другой: ${question.question}` })) };
  const works = [...group("7А", 25, [25, 25, 25, 25, 25, 25, 25, 2]), ...group("7Ә", 25, [6, 5, 4, 3, 2, 1, 0, 2])];
  await openAnalytics(page, [...works, ...group("7Б", 25, [25, 25, 25, 25, 25, 25, 25, 25], "Variant B")], { tests: { "Variant A": many, "Variant B": other } });
  const open = block(page).locator(":scope > div").first();
  await expect(open.locator(".item-stat > b")).toHaveText([7, 6, 5, 4, 3].map(n => `Вопрос ${n} (Вариант A)`));
  await expect(open).toContainText("Показано 5 вопросов из 7. Остальные — в полном списке ниже.");
  await expect(block(page).getByRole("heading", { name: "Трудно всем: меньше 50% в каждом классе, где был этот вопрос" })).toBeVisible();
  await block(page).locator("summary").click();
  await expect(block(page).locator("details .item-stat").first()).toContainText("Разобрать ещё раз: 7Ә");
  await fits(page);
  await shot(page, "ru-360-many");
});

test("what is hard for everyone names no class and is cut at five, the rest is in the full list", async ({ page }) => {
  const many = { ...variant, questions: Array.from({ length: 8 }, (_, i) => ({ ...variant.questions[1], id: `q${i + 1}`, question: `Вопрос на тему ${i + 1}` })) };
  // Question 1: 44% and 0%, a clear difference and hard for both.
  await openAnalytics(page, [...group("7А", 25, [11, 7, 6, 5, 4, 3, 2, 25]), ...group("7Ә", 25, [0, 7, 6, 5, 4, 3, 2, 25])], { tests: { "Variant A": many } });
  const lists = block(page).locator(":scope > div");
  await expect(lists).toHaveCount(2);
  await expect(lists.first()).toContainText("Разобрать ещё раз: 7Ә");
  await expect(lists.last().getByRole("heading")).toContainText("Трудно всем");
  await expect(lists.last().locator(".item-stat > b")).toHaveText([7, 6, 5, 4, 1].map(n => `Вопрос ${n}`));
  await expect(lists.last().locator("li").filter({ hasText: "44%" })).toBeVisible();
  await expect(lists.last()).not.toContainText("Разобрать ещё раз");
  await expect(lists.last()).toContainText("Показано 5 вопросов из 7. Остальные — в полном списке ниже.");
  await block(page).locator("summary").click();
  const all = block(page).locator("details .item-stat");
  await expect(all.locator("> b")).toHaveText([1, 2, 3, 4, 5, 6, 7, 8].map(n => `Вопрос ${n}`));
  await expect(all.first()).toContainText("Разобрать ещё раз: 7Ә");
  await fits(page);
  await shot(page, "ru-360-hard");
});

test("with several classes the Kazakh advice is in the plural", async ({ page }) => {
  await openAnalytics(page, [...group("7А", 25, [25, 25, 25, 25]), ...group("7Ә", 25, [5, 25, 25, 25]), ...group("7Б", 25, [6, 25, 25, 25])], { locale: "kk" });
  await expect(block(page)).toContainText("Мына сыныптармен қайта талдаңыз: 7Ә, 7Б");
});

test("in English, with works waiting for the teacher", async ({ page }) => {
  await openAnalytics(page, two.map((row, i) => i % 5 ? row : { ...row, percentage: null as unknown as number }), { locale: "en", width: 320 });
  await expect(block(page).getByRole("row").nth(1)).toContainText("graded: 19");
  // Words of the header are never cut in the middle.
  expect(await block(page).locator("thead th").evaluateAll(cells => cells.every(cell => cell.scrollWidth <= cell.clientWidth))).toBe(true);
  await fits(page);
  await shot(page, "en-320-pending");
});

test("few works, no clear difference and different variants are said plainly", async ({ page }) => {
  await openAnalytics(page, [...group("7А", 3, [3, 3, 3, 3]), ...group("7Ә", 3, [0, 0, 0, 0])]);
  await expect(block(page)).toContainText("не меньше 5 оценённых ответов на вопрос");
  await expect(block(page)).not.toContainText("Разобрать ещё раз");
  await shot(page, "ru-360-few");
  await page.unrouteAll();
  await openAnalytics(page, [...group("7А", 20, [18, 18, 18, 18]), ...group("7Ә", 20, [17, 17, 17, 17])]);
  await expect(block(page)).toContainText("Ни в одном вопросе разница не настолько велика, чтобы уверенно назвать какой-то класс слабее: она может быть случайной.");
  await page.unrouteAll();
  await openAnalytics(page, [...group("7А", 5, [5, 5, 5, 5]), ...group("7Ә", 5, [2, 5, 5, 5])]);
  await expect(block(page)).toContainText("она может быть случайной");
  await expect(block(page)).not.toContainText("Разобрать ещё раз");
  await page.unrouteAll();
  const other = { ...variant, questions: variant.questions.map(question => ({ ...question, question: `Другой: ${question.question}` })) };
  await openAnalytics(page, [...group("7А", 20, [18, 18, 18, 18]), ...group("7Ә", 20, [1, 1, 1, 1], "Variant B")], { tests: { "Variant A": variant, "Variant B": other } });
  await expect(block(page)).toContainText("Общих вопросов у классов нет");
  await shot(page, "ru-360-variants");
  await expect(block(page).locator(".item-stat")).toHaveCount(0);
});

test("one class has no block; without the list of classes the reason is given", async ({ page }) => {
  await openAnalytics(page, group("7А", 20, [18, 18, 18, 18]));
  await expect(block(page)).toHaveCount(0);
  await page.unrouteAll();
  await openAnalytics(page, two, { classesFail: true });
  await expect(block(page)).toHaveCount(0);
  await expect(page.getByText("Сравнение классов: Классы временно недоступны.")).toBeVisible();
});
