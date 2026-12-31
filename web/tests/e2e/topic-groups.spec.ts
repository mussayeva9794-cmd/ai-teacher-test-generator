import { expect, test, type Page } from "@playwright/test";

// Which topics to repeat and with whom, in the class analytics, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "44444444-4444-4444-8444-444444444444";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const variant = (tags: string[]) => ({ title: "Дроби", instructions: "", questions: tags.map((skill_tag, i) => ({ id: `q${i + 1}`, type: "multiple_choice", question: `Вопрос ${i + 1}`, options: ["да", "нет"], correct_answer: "да", explanation: "", skill_tag })) });
const topics = ["Сложение дробей", "Сложение дробей", "Проценты", "Углы"];
const work = (name: string, scores: (number | null)[], tags = topics, variant_name = "Variant A") => ({
  id: name, link_id: "l1", student_id: name, student_name: name, student_email: null, variant_name, percentage: 50, submitted_at: "2026-10-26T09:00:00Z", integrity: null, answers: {},
  result: { requires_manual_review: scores.includes(null), per_question: scores.map((score, i) => ({ id: `q${i + 1}`, skill_tag: tags[i], score: score ?? 0, requires_manual_review: score === null })) },
});
const works = [
  work("Айгерим", [0, 0, 1, 1]), work("Болат", [1, 0, 0, 1]),
  work("Дана", [0, 0, 1, null], topics.map(topic => ` ${topic.toUpperCase()}`), "Variant B"),
];

async function openAnalytics(page: Page, attempts: object[] = works, tags = topics) {
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: [] } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { owner_id: teacher.id, topic: "Дроби", language: "russian", grade_level: "5", created_at: "2026-10-20T10:00:00Z", id: TEST_ID, title: "Дроби", status: "published", variants: { "Variant A": variant(tags), "Variant B": variant(tags) } } } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts, summary: { count: attempts.length, graded_count: attempts.length, pending_review: 0, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await expect(page.locator(".heatmap")).toBeVisible();
}
const block = (page: Page) => page.locator(".topic-groups");
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("the groups of all variants open from the keyboard and are copied as text", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 360, height: 740 });
  await openAnalytics(page);
  const title = block(page).getByText("Кому какую тему повторить (2)");
  await expect(block(page).getByText("Айгерим, Дана")).toBeHidden();
  await title.focus();
  await page.keyboard.press("Enter");
  const group = block(page).locator(".item-stat");
  await expect(group.locator("b")).toHaveText(["Сложение дробей", "Проценты"]);
  await expect(group.first()).toContainText("Результат класса: 17%, вопросов у ученика: 2");
  await expect(group.first()).toContainText("Меньше половины баллов: 2 из 3");
  await expect(group.first()).toContainText("Айгерим, Дана");
  await expect(group.last()).toContainText("Болат");
  await expect(block(page)).toContainText("Темы, где меньше половины баллов не набрал никто: Углы (100%). Не учтены ответы без отдельной оценки: 1.");
  await fits(page);
  // Another variant on the screen changes nothing: the block is about the whole class.
  await page.getByRole("button", { name: "Вариант B" }).click();
  await expect(group).toHaveCount(2);
  await block(page).getByRole("button", { name: "Скопировать список" }).click();
  await expect(block(page).getByRole("status")).toHaveText("Список скопирован.");
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("Кому какую тему повторить\nТест: Дроби\n\nСложение дробей\n");
  expect(text).toContain("Меньше половины баллов: 2 из 3\nАйгерим, Дана\n\nПроценты\n");
});

test("a failed copy leaves the text selected for copying by hand", async ({ page }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await page.setViewportSize({ width: 360, height: 740 });
  await openAnalytics(page);
  await block(page).getByText("Кому какую тему повторить").click();
  await block(page).getByRole("button", { name: "Скопировать список" }).click();
  await expect(block(page).getByRole("alert")).toContainText("Выделите текст и скопируйте его вручную");
  const field = block(page).getByRole("textbox");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(/Айгерим, Дана/);
  await fits(page);
});

test("without groups there is one line, and with one topic or none no block", async ({ page }) => {
  await openAnalytics(page, [work("Айгерим", [1, 1, 1, 1])]);
  await expect(block(page)).toHaveText("Темы, где меньше половины баллов не набрал никто: Проценты (100%), Сложение дробей (100%), Углы (100%).");
  await expect(block(page).getByRole("button")).toHaveCount(0);
  // Full marks set by the teacher overrule the automatic marks of the heat map, and the block says so.
  await page.unrouteAll();
  const graded = work("Айгерим", [0, 0, 1, 1]);
  await openAnalytics(page, [{ ...graded, percentage: 100, result: { ...graded.result, manually_reviewed_by: "teacher-1" } }]);
  await expect(block(page)).toContainText("Сложение дробей (100%)");
  await expect(block(page)).toContainText("У работ, которым учитель поставил 100%, все ответы считаются верными.");
  for (const tag of ["Дроби", ""]) {
    await page.unrouteAll();
    const same = topics.map(() => tag);
    await openAnalytics(page, [work("Айгерим", [0, 0, 1, 1], same)], same);
    await expect(block(page)).toHaveCount(0);
  }
});
