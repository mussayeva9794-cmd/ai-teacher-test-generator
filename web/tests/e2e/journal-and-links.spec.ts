import { expect, test, type Page } from "@playwright/test";
import { questionVersions } from "../../lib/board-review";
import type { Question } from "../../lib/types";

// The results journal and the Share tab against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "дроби", correct_answer: "" };
const longWord = "Электроэнцефалографическийметодисследованиядеятельности";
const questions: Question[] = [
  { ...base, id: "q1", type: "multiple_choice", question: `Сколько будет $\\frac{1}{2} + \\frac{1}{2}$? ${longWord}`, options: ["1", "2"], correct_answer: "1" },
  { ...base, id: "q2", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4"], correct_answers: ["2", "3"] },
  { ...base, id: "q3", type: "problem", question: "Тело едет {v} м/с в течение 8 с. Какой путь?", variables: [{ name: "v", min: 5, max: 20 }], formula: "v*8", unit: "м" },
  { ...base, id: "q4", type: "short_answer", question: "Как называется дробь с числителем больше знаменателя?", correct_answer: "неправильная" },
];
const variants = Object.fromEntries(["A", "B", "C", "D"].map(name => [`Variant ${name}`, { title: "Дроби", instructions: "", questions }]));

const work = (id: string, name: string, order: string[], answers: Record<string, unknown>, scores: Record<string, number>, speed: number) => ({
  id, link_id: "l1", student_id: id, student_name: name, student_email: null, variant_name: "Variant A", percentage: null, answers, submitted_at: "2026-10-24T09:30:00Z", integrity: null,
  problems: { q3: { question: `Тело едет ${speed} м/с в течение 8 с. Какой путь?`, answer: `${speed * 8} м` } },
  result: { requires_manual_review: true, per_question: order.map(question => ({ id: question, skill_tag: "дроби", score: scores[question] ?? 0, requires_manual_review: question === "q4" && Boolean(answers.q4) })) },
});
const attempts = [
  work("s1", "Айгерим", ["q4", "q2", "q1", "q3"], { q1: "2", q2: ["2"], q3: "96", q4: "смешанная" }, { q2: 0.5, q3: 1 }, 12),
  work("s2", "Данияр", ["q3", "q1", "q4", "q2"], { q1: "1", q3: "50" }, { q1: 1 }, 7),
];

type Options = { width?: number; today?: Question[]; links?: unknown[]; saveStatus?: number; works?: Record<string, unknown>[]; versioned?: boolean };
async function openTest(page: Page, { width = 1280, today = questions, links = [], saveStatus = 200, works = attempts, versioned = true }: Options = {}) {
  const calls: { what: string; body: Record<string, never> }[] = [];
  const state = { versionsFail: false, saveStatus, fullLists: 0 };
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  let stored: object = { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { ...variants, "Variant A": { ...variants["Variant A"], questions: today } } };
  await page.route(`**/api/tests/${TEST_ID}`, async route => {
    if (route.request().method() !== "PATCH") return route.fulfill({ json: { test: stored } });
    calls.push({ what: "save", body: route.request().postDataJSON() });
    // Slow enough for a second press to arrive while the first is at work.
    await new Promise(resolve => setTimeout(resolve, 150));
    if (state.saveStatus !== 200) return route.fulfill({ status: state.saveStatus, json: { error: "Could not save." } });
    stored = { ...stored, ...route.request().postDataJSON() };
    return route.fulfill({ json: { test: { id: TEST_ID, status: "published" } } });
  });
  await page.route(`**/api/tests/${TEST_ID}/share`, route => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { links } });
    calls.push({ what: "link", body: route.request().postDataJSON() });
    return route.fulfill({ json: { token: "new", url: "https://example.com/s/new" } });
  });
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => {
    const all = route.request().url().includes("all=true");
    if (all) state.fullLists += 1;
    if (all && state.versionsFail) return route.fulfill({ status: 503, json: { error: "Could not load results." } });
    // As the real route: only the full list has the fingerprints of the questions.
    return route.fulfill({ json: { attempts: works.map(row => all && versioned ? { ...row, versions: questionVersions(questions) } : row), summary: { count: 2, graded_count: 0, pending_review: 2, average: 0 }, page: 0, page_size: 50, total_pages: 1, has_more: false } });
  });
  await page.goto(`/tests/${TEST_ID}`);
  return { calls, state };
}
const work1 = (page: Page, name: string) => page.locator(".result-row", { hasText: name });
async function openWork(page: Page, name: string) {
  await work1(page, name).locator("summary").click();
  return work1(page, name).locator(".journal-question");
}
const noSidewaysScroll = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

test("two students with different question orders get the numbers and texts of the test", async ({ page }) => {
  await openTest(page, { width: 360 });
  await page.getByRole("button", { name: "Результаты" }).click();
  const first = await openWork(page, "Айгерим"), second = await openWork(page, "Данияр");
  for (const rows of [first, second]) {
    await expect(rows.locator("b:first-child").filter({ hasText: /^Вопрос/ })).toHaveText(["Вопрос 1", "Вопрос 2", "Вопрос 3", "Вопрос 4"]);
    await expect(rows.nth(1)).toContainText("Какие числа простые?");
    await expect(rows.nth(3)).toContainText("Как называется дробь");
  }
  await expect(first.locator(".review-verdict")).toHaveText(["Неверно", "Частично верно · 50%", "Верно", "Требует ручной проверки"]);
  await expect(second.locator(".review-verdict")).toHaveText(["Верно", "Неверно", "Неверно", "Неверно"]);

  // The formula is drawn, the answer and the right one stand below it.
  await expect(first.nth(0).locator(".katex").first()).toBeVisible();
  await expect(first.nth(0)).toContainText("Ответ: 2");
  await expect(first.nth(0)).toContainText("Правильный ответ: 1");
  await expect(first.nth(1)).toContainText("Правильный ответ: 2; 3");
  await expect(first.nth(3)).toContainText("Правильный ответ: неправильная");
  await expect(second.nth(0)).not.toContainText("Правильный ответ");
  await expect(second.nth(1)).toContainText("Ответ: Нет ответа");
  // Own numbers for each; the right answer only where it is needed.
  await expect(first.nth(2)).toContainText("12 м/с");
  await expect(first.nth(2)).not.toContainText("Верный ответ");
  await expect(second.nth(2)).toContainText("7 м/с");
  await expect(second.nth(2)).toContainText("Верный ответ для этого ученика: 56 м");
  await noSidewaysScroll(page, 360);

  // The heat map numbers the same questions the same way.
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await expect(page.locator(".heatmap thead th").nth(2)).toHaveAttribute("title", "Какие числа простые?");
  await expect(page.locator(".heatmap thead th").nth(2)).toHaveText("2");
});

test("a question edited or removed after sharing is not shown with a wrong text or number", async ({ page }) => {
  await openTest(page, { today: [questions[3], { ...questions[1], question: "Какие числа чётные?" }, questions[2]] });
  await page.getByRole("button", { name: "Результаты" }).click();
  const rows = await openWork(page, "Айгерим");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Вопрос 1");
  await expect(rows.nth(0)).toContainText("Как называется дробь");
  await expect(rows.nth(1)).toContainText("Вопрос изменён после выдачи теста");
  await expect(rows.nth(1)).toContainText("Ответ: 2");
  await expect(rows.nth(1)).not.toContainText(/чётные|Правильный ответ:/);
  await expect(rows.nth(3)).toContainText("Вопрос удалён из теста после выдачи");
  await expect(rows.nth(3)).not.toContainText(/Вопрос \d/);
});

test("when the wording cannot be checked the answers stay, and the teacher can try again", async ({ page }) => {
  const { state } = await openTest(page);
  state.versionsFail = true;
  await page.getByRole("button", { name: "Результаты" }).click();
  const rows = await openWork(page, "Айгерим");
  await expect(work1(page, "Айгерим").getByRole("alert")).toContainText("Не удалось загрузить тексты вопросов.");
  await expect(rows.nth(1)).toContainText("Ответ: 2");
  await expect(rows.nth(1)).not.toContainText("Какие числа простые?");
  state.versionsFail = false;
  await work1(page, "Айгерим").getByRole("button", { name: "Обновить" }).click();
  await expect(rows.nth(1)).toContainText("Какие числа простые?");
  await expect(work1(page, "Айгерим").getByRole("alert")).toHaveCount(0);
  await expect(work1(page, "Айгерим").locator("summary")).toBeFocused();
});

const unsureNote = /Вопросы могли измениться после выдачи этой ссылки/;
test("on an old link the teacher is told that the questions may have changed", async ({ page }) => {
  await openTest(page, { width: 390, versioned: false, today: [questions[0], questions[1], questions[2], { ...questions[3], question: "Новая формулировка", correct_answer: "десятичная" }] });
  await page.getByRole("button", { name: "Результаты" }).click();
  const rows = await openWork(page, "Айгерим");
  await expect(work1(page, "Айгерим").getByText(unsureNote)).toHaveCount(1);
  await expect(work1(page, "Айгерим").getByText(unsureNote)).toBeVisible();
  await expect(rows.nth(3)).toContainText("Новая формулировка");
  await expect(rows.nth(3)).toContainText("Правильный ответ: десятичная");
});

test("edits not saved yet change neither the wording nor the numbers in the results; saved ones do", async ({ page }) => {
  await openTest(page);
  await page.getByLabel("Формулировка").nth(1).fill("Какие числа чётные?");
  await page.getByRole("button", { name: "Ниже: Вопрос 1" }).click();
  await page.getByRole("button", { name: "Результаты" }).click();
  const rows = await openWork(page, "Айгерим");
  await expect(rows.nth(1)).toContainText("Вопрос 2");
  await expect(rows.nth(1)).toContainText("Какие числа простые?");
  await expect(page.getByText("Вопрос изменён после выдачи теста")).toHaveCount(0);
  await expect(page.getByText(unsureNote)).toHaveCount(0);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await expect(page.locator(".heatmap thead th").nth(2)).toHaveAttribute("title", "Какие числа простые?");

  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await page.getByRole("button", { name: "Результаты" }).click();
  const after = await openWork(page, "Айгерим");
  await expect(after.nth(0)).toContainText("Вопрос изменён после выдачи теста");
  await expect(after.nth(1)).toContainText("Сколько будет");
});

test("the wording of all links is downloaded once", async ({ page }) => {
  const { state } = await openTest(page, { works: [attempts[0], { ...attempts[1], link_id: "l2" }] });
  await page.getByRole("button", { name: "Результаты" }).click();
  await expect((await openWork(page, "Айгерим")).nth(1)).toContainText("Какие числа простые?");
  await expect((await openWork(page, "Данияр")).nth(1)).toContainText("Какие числа простые?");
  expect(state.fullLists).toBe(1);
});

for (const arrives of [true, false]) test(`a work of a new link opened during an older download is asked for once more (${arrives ? "found" : "still missing"})`, async ({ page }) => {
  const works = [attempts[0], { ...attempts[1], link_id: "l2" }];
  await openTest(page, { works });
  let asked = 0, release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/tests/${TEST_ID}/attempts?all=true`, async route => {
    asked += 1;
    const rows = asked > 1 && arrives ? works : works.slice(0, 1);
    if (asked === 1) await held;
    await route.fulfill({ json: { attempts: rows.map(row => ({ ...row, versions: questionVersions(questions) })) } });
  });
  await page.getByRole("button", { name: "Результаты" }).click();
  const first = await openWork(page, "Айгерим"), second = await openWork(page, "Данияр");
  await expect(work1(page, "Данияр").getByText("Загрузка...")).toBeVisible();
  expect(asked).toBe(1);
  release();
  await expect(first.nth(1)).toContainText("Какие числа простые?");
  await expect(second.nth(1)).toContainText("Какие числа простые?");
  await expect(work1(page, "Данияр").getByText(unsureNote)).toHaveCount(arrives ? 0 : 1);
  await page.waitForTimeout(300);
  expect(asked).toBe(2);
});

test("the note above a reviewed work explains the marks only when there are some", async ({ page }) => {
  const reviewed = (row: typeof attempts[number], ids: string[]) => ({ ...row, percentage: 60, result: { per_question_scoring: "unscored", manually_reviewed_by: "teacher-1", per_question: row.result.per_question.filter(({ id }) => ids.includes(id)).map(({ score, ...rest }) => (
    { ...rest, score: null, requires_manual_review: false, ...(rest.requires_manual_review ? {} : { auto_score: score }) })) } });
  await openTest(page, { works: [reviewed(attempts[0], ["q1", "q4"]), { ...reviewed(attempts[0], ["q4"]), id: "s2", student_name: "Данияр" }] });
  await page.getByRole("button", { name: "Результаты" }).click();
  await expect((await openWork(page, "Айгерим")).locator(".review-verdict")).toHaveText(["Неверно", "Не оценено по вопросу"]);
  await expect(work1(page, "Айгерим").getByText("Отметки у вопросов поставлены автоматической проверкой.")).toBeVisible();
  await openWork(page, "Данияр");
  await expect(work1(page, "Данияр").getByText("Итоговая оценка выставлена вручную.", { exact: true })).toBeVisible();
});

for (const width of [360, 390, 1280]) test(`a wide formula scrolls inside its own line at ${width}px`, async ({ page }) => {
  // One long fraction cannot wrap; the sum after it can, and its lines are tall.
  const sum = Array.from({ length: 60 }, (_, i) => `x_{${i}}`).join("+");
  const formula = `$\\frac{${sum}}{2}$ и $${Array.from({ length: 40 }, (_, i) => `\\frac{\\frac{a}{b}}{${i}}`).join("+")}$`;
  const wide = { ...questions[0], question: `Упростите: ${formula}` };
  await openTest(page, { width, versioned: false, today: [wide, ...questions.slice(1)] });
  await page.getByRole("button", { name: "Результаты" }).click();
  const rows = await openWork(page, "Айгерим");
  await expect(rows.nth(0).locator(".katex").first()).toBeVisible();
  await noSidewaysScroll(page, width);
  const text = await rows.nth(0).locator("p").first().evaluate(box => ({ wide: box.scrollWidth > box.clientWidth, cut: box.scrollHeight - box.clientHeight }));
  expect(text).toEqual({ wide: true, cut: 0 });
  // Ordinary text wraps and needs no scrolling.
  expect(await rows.nth(3).locator("p").evaluateAll(boxes => boxes.every(box => box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight))).toBe(true);
});

const share = (page: Page) => page.getByRole("button", { name: "Поделиться" }).click();
const editTitle = async (page: Page, title: string) => { await page.getByLabel("Название теста").fill(title); await share(page); };

test("unsaved edits are saved first and then one link is created", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  const { calls } = await openTest(page, { width: 390 });
  await share(page);
  await expect(page.getByRole("button", { name: "Создать и скопировать ссылку" })).toBeVisible();
  await page.getByRole("button", { name: "Вопросы" }).click();
  await editTitle(page, "Дроби, новая версия");
  const create = page.getByRole("button", { name: "Сохранить и создать ссылку" });
  await expect(create).toHaveAccessibleDescription(/Есть несохранённые изменения/);
  await noSidewaysScroll(page, 390);
  await create.dblclick();
  await expect(page.getByRole("status").filter({ hasText: "https://example.com/s/new" })).toBeVisible();
  expect(calls.map(({ what }) => what)).toEqual(["save", "link"]);
  expect(calls[0].body).toMatchObject({ title: "Дроби, новая версия" });
  await expect(page.getByRole("button", { name: "Создать и скопировать ссылку" })).toBeEnabled();
});

test("when saving fails no link is created and the edits stay", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  const { calls, state } = await openTest(page, { saveStatus: 503 });
  await editTitle(page, "Дроби, новая версия");
  const create = page.getByRole("button", { name: "Сохранить и создать ссылку" });
  await create.click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось сохранить изменения." })).toBeVisible();
  await expect(create).toBeEnabled();
  expect(calls.map(({ what }) => what)).toEqual(["save"]);
  state.saveStatus = 200;
  await create.click();
  await expect.poll(() => calls.map(({ what }) => what)).toEqual(["save", "save", "link"]);
});

test("edits that cannot be saved bring the teacher to the place to correct", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  const { calls } = await openTest(page);
  await editTitle(page, "");
  await page.getByRole("button", { name: "Сохранить и создать ссылку" }).click();
  await expect(page.getByLabel("Название теста")).toBeFocused();
  await expect(page.locator(".page-notice").getByRole("alert")).toBeVisible();
  await page.getByLabel("Название теста").fill("Дроби");
  await page.getByLabel("Формулировка").first().fill("");
  await share(page);
  await page.getByRole("button", { name: "Сохранить и создать ссылку" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Исправьте отмеченные вопросы" })).toBeVisible();
  await expect(page.getByLabel("Формулировка").first()).toBeVisible();
  expect(calls).toEqual([]);
});

test("a deadline that has passed is refused, also when it passes while the page is open", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  await page.clock.install({ time: new Date("2026-10-20T10:00:00Z") });
  const { calls } = await openTest(page);
  await share(page);
  const field = page.getByLabel("Дедлайн");
  const create = page.getByRole("button", { name: "Создать и скопировать ссылку" });
  await expect(field).toHaveAttribute("min", /^2026-10-20T15:0\d$/);
  // 14:59 in Almaty is a minute ago, though it is later than 10:00 UTC.
  await field.fill("2026-10-20T14:59");
  await expect(field).toHaveAccessibleDescription(/Этот срок уже прошёл/);
  await create.click();
  await expect(page.getByRole("alert").filter({ hasText: "Этот срок уже прошёл" })).toBeVisible();
  await expect(field).toBeFocused();

  await field.fill("2026-10-20T15:30");
  await expect(page.getByText(/^Тест закроется 20 октября.+15:30\.$/)).toBeVisible();
  await page.clock.fastForward("40:00");
  await expect(field).toHaveAccessibleDescription(/Этот срок уже прошёл/);
  await create.click();
  await expect(field).toBeFocused();
  expect(calls).toEqual([]);

  await field.fill("2026-10-20T18:00");
  await create.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].body).toMatchObject({ settings: { deadline_at: "2026-10-20T13:00:00.000Z" } });
});

test("link cards tell a passed deadline from an open link and show the limits", async ({ page }) => {
  const link = (id: string, deadline_at: string | null, timer_minutes: number, is_active = true) => ({ id, token: id, url: `https://example.com/s/${id}-0123456789abcdef0123456789abcdef`, variant_name: "Variant A", class_id: null, is_active, settings: { allowed_students: [], deadline_at, timer_minutes }, created_at: "2026-10-20T10:00:00Z" });
  await openTest(page, { width: 360, links: [link("open", "2099-12-28T13:00:00Z", 40), link("past", "2026-01-05T04:30:00Z", 21), link("closed", "2026-01-05T04:30:00Z", 0, false), link("plain", null, 0)] });
  await share(page);
  const cards = page.locator(".list-item", { hasText: "https://example.com/s/" });
  await expect(cards.locator(".pill")).toHaveText(["Открыта", "Срок прошёл", "Закрыта", "Открыта"]);
  await expect(cards.nth(0)).toContainText("Срок сдачи: 28.12.2099, 18:00 · Время на выполнение: 40 минут");
  await expect(cards.nth(1)).toContainText("Срок сдачи: 05.01.2026, 09:30 · Время на выполнение: 21 минута");
  await expect(cards.nth(3)).not.toContainText(/Срок|Время/);
  await noSidewaysScroll(page, 360);
});
