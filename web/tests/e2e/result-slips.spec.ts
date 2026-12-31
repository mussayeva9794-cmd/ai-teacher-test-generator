import { expect, test, type Page } from "@playwright/test";
import { questionVersions } from "../../lib/board-review";
import type { Question } from "../../lib/types";

// The slips for students against mocked Supabase Auth and API routes (as in journal-and-links.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", correct_answer: "" };
const questions: Question[] = [
  { ...base, id: "q1", skill_tag: "Сложение дробей", type: "multiple_choice", question: "Сколько будет $\\frac{1}{2} + \\frac{1}{2}$?", options: ["1", "2"], correct_answer: "1" },
  { ...base, id: "q2", skill_tag: "Простые числа", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4"], correct_answers: ["2", "3"] },
  { ...base, id: "q3", skill_tag: "Простые числа", type: "short_answer", question: "Как называется дробь с числителем больше знаменателя?", correct_answer: "неправильная" },
];
const work = (id: string, name: string, percentage: number | null, answers: Record<string, unknown>, scores: number[]) => ({
  id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@example.com`, variant_name: "Variant A", percentage, answers, submitted_at: "2026-10-24T09:30:00Z", integrity: null,
  result: { requires_manual_review: percentage === null, per_question: questions.map((question, i) => ({ id: question.id, skill_tag: question.skill_tag, score: scores[i], requires_manual_review: percentage === null && question.id === "q3" })) },
});
const works = [
  work("s1", "Данияр", null, { q1: "1", q2: ["2", "3"], q3: "смешанная" }, [1, 1, 0]),
  work("s2", "Айгерим", 50, { q1: "2", q2: ["2"], q3: "неправильная" }, [0, 0.5, 1]),
  work("s3", "Болат", 100, { q1: "1", q2: ["2", "3"], q3: "неправильная" }, [1, 1, 1]),
];

async function openResults(page: Page, { width = 1280, today = questions, language = "russian", rows = works, versioned = true } = {}) {
  const state = { fail: false };
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language, grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "Дроби", instructions: "", questions: today } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => {
    const all = route.request().url().includes("all=true");
    if (all && state.fail) return route.fulfill({ status: 503, json: { error: "Could not load results." } });
    return route.fulfill({ json: { attempts: rows.map(row => all && versioned ? { ...row, versions: questionVersions(questions) } : row), summary: { count: 3, graded_count: 2, pending_review: 1, average: 75 }, page: 0, page_size: 50, total_pages: 1, has_more: false } });
  });
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  return state;
}
const opener = (page: Page) => page.getByRole("button", { name: "Листки для учеников" });
const view = (page: Page) => page.getByRole("dialog", { name: "Листки для учеников" });

test("one slip for each student: result, mistakes, right answers and topics", async ({ page }) => {
  await openResults(page);
  await opener(page).click();
  const slips = view(page).getByRole("article");
  await expect(slips.getByRole("heading", { level: 2 })).toHaveText(["Айгерим", "Болат", "Данияр"]);

  const first = slips.nth(0);
  await expect(first).toContainText("Дроби · 24.10.2026");
  await expect(first).toContainText("Баллы: 1.5 из 3 · 50%");
  await expect(first.getByRole("listitem")).toHaveCount(2);
  await expect(first.locator(".katex").first()).toBeVisible();
  await expect(first.getByRole("listitem").nth(0)).toContainText("Ответ: 2");
  await expect(first.getByRole("listitem").nth(0)).toContainText("Правильный ответ: 1");
  await expect(first.getByRole("listitem").nth(1)).toContainText("Вопрос 2. Какие числа простые?Частично верно · 50% · Ответ: 2 · Правильный ответ: 2; 3");
  await expect(first).toContainText("Темы для повторения: Сложение дробей, Простые числа");
  await expect(slips.nth(1)).toContainText("Ошибок нет. Отличная работа!");

  await expect(slips.nth(2)).toContainText("Предварительно: учитель проверил ещё не все ответы");
  await expect(slips.nth(2)).toContainText("Ещё не проверено учителем: Вопрос 3 (Как называется дробь с числителем больше знаменателя?)");
  await expect(slips.nth(2)).not.toContainText(/Неверно|Отличная|Темы|%/);
  await expect(view(page)).toContainText("Работ, которые ещё ждут вашей проверки: 1.");
  await expect(view(page)).not.toContainText("@example.com");
});

test("the right answers can be left out", async ({ page }) => {
  await openResults(page);
  await opener(page).click();
  const note = view(page).getByText("В листках есть правильные ответы");
  await expect(note).toBeVisible();
  await view(page).getByLabel("Печатать правильные ответы").uncheck();
  await expect(note).toHaveCount(0);
  await expect(view(page).getByText(/Правильный ответ:/)).toHaveCount(0);
  await expect(view(page).getByRole("article").nth(0)).toContainText("Ответ: 2");
});

test("on paper only the slips are left, black on white and whole", async ({ page }) => {
  await openResults(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await opener(page).click();
  await view(page).getByRole("button", { name: "Печать / PDF" }).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(view(page).getByRole("article")).toHaveCount(3);
  await expect(page.locator("h1")).toBeHidden();
  await expect(view(page).getByRole("button", { name: "Закрыть" })).toBeHidden();
  await expect(view(page).getByText("В листках есть правильные ответы")).toBeHidden();
  const slip = await view(page).getByRole("article").first().evaluate(element => {
    const { color, backgroundColor, breakInside, borderBottomStyle } = getComputedStyle(element);
    return { color, backgroundColor, breakInside, borderBottomStyle };
  });
  expect(slip).toEqual({ color: "rgb(17, 17, 17)", backgroundColor: "rgb(255, 255, 255)", breakInside: "avoid", borderBottomStyle: "dashed" });
});

test("on a phone the slips fit, the keyboard stays inside and Escape returns to the button", async ({ page }) => {
  await openResults(page, { width: 360 });
  await opener(page).click();
  await expect(view(page)).toBeFocused();
  await expect(view(page).getByRole("article")).toHaveCount(3);
  expect(await view(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest(".slips")))).toBe(true);
  }
  await view(page).getByRole("checkbox").focus();
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

test("a failed download can be tried again", async ({ page }) => {
  const state = await openResults(page);
  state.fail = true;
  await opener(page).click();
  await expect(view(page).getByRole("alert")).toBeVisible();
  await expect(view(page).getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
  state.fail = false;
  await view(page).getByRole("button", { name: "Обновить" }).click();
  await expect(view(page).getByRole("article")).toHaveCount(3);
});

test("a question edited after the test keeps its new text off the slips, which speak the language of the test", async ({ page }) => {
  await openResults(page, { language: "kazakh", today: [{ ...questions[0], question: "Новый текст", correct_answer: "2" }, ...questions.slice(1)] });
  await opener(page).click();
  const first = view(page).getByRole("article").nth(0);
  await expect(first).toContainText("1-сұрақ");
  await expect(first).toContainText("Сұрақ тест берілгеннен кейін өзгертілген");
  await expect(first).not.toContainText("Новый текст");
  await expect(first.getByRole("listitem").nth(0)).not.toContainText("Дұрыс жауап:");
  await expect(first).toContainText("Қайталайтын тақырыптар: Сложение дробей, Простые числа");
});

test("on an old link the note stays true without the right answers", async ({ page }) => {
  await openResults(page, { versioned: false });
  await opener(page).click();
  await view(page).getByLabel("Печатать правильные ответы").uncheck();
  const slips = view(page).getByRole("article");
  await expect(slips.nth(0)).toContainText("Вопросы могли измениться после теста: здесь они приведены в нынешнем виде.");
  await expect(slips.nth(0)).not.toContainText(/правильн/i);
  await expect(slips.nth(2)).toContainText("Номера вопросов указаны по порядку в тесте учителя.");
});

test("marks next to a total set by the teacher are said to be automatic", async ({ page }) => {
  const reviewed = { ...works[1], percentage: 80, result: { requires_manual_review: false, manually_reviewed_by: teacher.id, per_question_scoring: "unscored", per_question: works[1].result.per_question.map(({ score, ...row }) => ({ ...row, score: null, auto_score: score })) } };
  await openResults(page, { rows: [reviewed as unknown as typeof works[number]] });
  await opener(page).click();
  const slip = view(page).getByRole("article");
  await expect(slip).toContainText("80%");
  await expect(slip).toContainText("Отметки у вопросов поставлены автоматической проверкой.");
  await expect(slip).not.toContainText("Баллы");
});
