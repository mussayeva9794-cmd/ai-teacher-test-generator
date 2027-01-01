import { expect, test, type Page } from "@playwright/test";
import { withoutHas } from "./old-browser";

// New question types, the after-submission review, class analytics and AI
// score suggestions, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const authKey = () => `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
const session = (user: object) => JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });

const student = { id: "student-1", aud: "authenticated", role: "authenticated", email: "s@example.com", app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик" }, created_at: "2026-10-01T00:00:00Z" };
const TOKEN = "types-token";

async function openStudentTest(page: Page) {
  const mock = { drafts: [] as { answers: Record<string, unknown> }[], submits: 0 };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [authKey(), session(student)]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: student }));
  await page.route(url => url.pathname === `/api/share/${TOKEN}`, route => route.fulfill({ json: {
    submitted: false, title: "Числа", topic: "Повторение", variant_name: "Variant A",
    variant: { instructions: "", questions: [
      { id: "s1", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4", "9"], skill_tag: "" },
      { id: "o1", type: "ordering", question: "От меньшего к большему", items: ["1/2", "1/4", "1"], skill_tag: "" },
    ] },
    settings: { one_question_at_a_time: false, reveal_score: true },
    answers: {}, closes_at: null, saved_at: new Date().toISOString(), expired: false, server_now: new Date().toISOString(),
  } }));
  await page.route(`**/api/share/${TOKEN}/draft`, async route => {
    mock.drafts.push(route.request().postDataJSON());
    await route.fulfill({ json: { saved_at: new Date().toISOString() } });
  });
  await page.route(`**/api/share/${TOKEN}/submit`, async route => {
    mock.submits += 1;
    await route.fulfill({ json: { submitted: true, percentage: 67, review: [
      { id: "s1", question: "Какие числа простые?", given: "2; 3", correct: "2; 3", explanation: "", score: 1 },
      { id: "o1", question: "От меньшего к большему", given: "1/2 → 1/4 → 1", correct: "1/4 → 1/2 → 1", explanation: "Четверть меньше половины.", score: 0.33 },
    ] } });
  });
  await page.goto(`/s/${TOKEN}`);
  await expect(page.getByText("Какие числа простые?")).toBeVisible();
  return mock;
}

test("students tick several answers and put items in order", async ({ page }) => {
  const mock = await openStudentTest(page);
  await page.getByLabel("2", { exact: true }).check();
  await page.getByLabel("3", { exact: true }).check();
  await page.getByRole("button", { name: "Поднять: 1/4" }).click();
  await expect(page.locator(".order-list li span")).toHaveText(["1/4", "1/2", "1"]);
  await expect.poll(() => JSON.stringify(mock.drafts.at(-1)?.answers)).toBe(JSON.stringify({ s1: ["2", "3"], o1: ["1/4", "1/2", "1"] }));
});

test("after submitting, an allowed review shows the right answers and explanations", async ({ page }) => {
  await openStudentTest(page);
  await page.getByRole("button", { name: "Проверить и завершить" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Да, отправить" }).click();
  const review = page.getByRole("region", { name: "Разбор ответов" });
  await expect(review).toBeVisible();
  await expect(review.locator(".review-right")).toHaveCount(1);
  const partly = review.locator(".review-partly");
  await expect(partly.getByText("Частично верно")).toBeVisible();
  await expect(partly.getByText("1/4 → 1/2 → 1")).toBeVisible();
  await expect(partly.getByText("Четверть меньше половины.")).toBeVisible();
});

const TEST_ID = "33333333-3333-4333-8333-333333333333";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const questions = [
  { id: "q1", type: "multiple_choice", question: "2 + 2?", options: ["3", "4", "5"], correct_answer: "4", explanation: "", skill_tag: "" },
  { id: "q2", type: "short_answer", question: "Столица Казахстана?", correct_answer: "Астана", explanation: "", skill_tag: "" },
];
const variant = { title: "Повторение", instructions: "", questions };
const lists = { ...variant, questions: [
  { ...questions[0], id: "s", type: "multiple_select", options: Array.from({ length: 24 }, (_, i) => `${i + 1}`), correct_answers: ["18", "22"] },
  { ...questions[1], id: "m", type: "matching", pairs: [{ left: "кот", right: "мяу" }, { left: "пёс", right: "гав" }] },
  { ...questions[1], id: "o", type: "ordering", items: ["один", "два", "три"] },
] };
const attempt = (id: string, name: string, answers: Record<string, unknown>, scores: [string, number, boolean?][], percentage: number | null) => ({
  id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, answers, submitted_at: "2026-10-26T09:00:00Z",
  result: { requires_manual_review: percentage === null, per_question: scores.map(([qid, score, review]) => ({ id: qid, skill_tag: "", score, requires_manual_review: Boolean(review) })) },
  integrity: null,
});
const attempts = [
  attempt("a1", "Айгерим", { q1: "4", q2: "Астана" }, [["q1", 1], ["q2", 1]], 100),
  attempt("a2", "Болат", { q1: "3", q2: "Алматы" }, [["q1", 0], ["q2", 0]], 0),
  attempt("a3", "Дана", { q1: "3", q2: "город Астана" }, [["q1", 0], ["q2", 0, true]], null),
  { ...attempt("b1", "Ерлан", {}, [["s", 0], ["m", 0], ["o", 0]], 0), variant_name: "Variant B" },
];

async function openResults(page: Page, works = attempts, list: object[] = questions) {
  const calls = { suggest: 0, reviews: [] as unknown[] };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [authKey(), session(teacher)]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: {
    id: TEST_ID, owner_id: teacher.id, title: "Повторение", topic: "Повторение", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z",
    variants: { "Variant A": { ...variant, questions: list }, "Variant B": lists, "Variant C": variant, "Variant D": variant },
  } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: {
    attempts: works, summary: { count: 3, graded_count: 2, pending_review: 1, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false,
  } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts/suggest`, async route => {
    calls.suggest += 1;
    await route.fulfill({ json: { suggestions: [{ attempt_id: "a3", percentage: 50, questions: [{ id: "q2", score: 1, comment: "Ответ верный по смыслу." }] }] } });
  });
  await page.route(`**/api/tests/${TEST_ID}/attempts/review`, async route => {
    calls.reviews.push(route.request().postDataJSON());
    await route.fulfill({ json: { reviewed: true, percentage: 50 } });
  });
  await page.goto(`/tests/${TEST_ID}`);
  await page.getByRole("button", { name: "Результаты" }).click();
  return calls;
}

test("class analytics shows the heat map and the hardest question first", async ({ page }) => {
  await openResults(page);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  const heat = page.locator(".heatmap");
  await expect(heat.getByRole("rowheader", { name: /Айгерим/ })).toBeVisible();
  // The email under each name tells apart students with the same name.
  await expect(heat.locator("tbody tr").first().locator(".student-email")).toHaveText(/@school\.kz$/);
  await expect(heat.locator("tbody tr").first().locator("td.heat-right")).toHaveCount(2);
  await expect(heat.locator("tbody tr").nth(2).locator("td.heat-pending")).toHaveCount(1);
  const first = page.locator(".item-stat").first();
  await expect(first.getByText("Вопрос 1")).toBeVisible();
  await expect(first.getByText("Трудный — стоит повторить тему")).toBeVisible();
  await expect(first.getByText("«3» × 2")).toBeVisible();
});

test("the teacher goes through the hardest questions on the board without student names", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openResults(page);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  const opener = page.getByRole("button", { name: "Разобрать на доске" });
  await opener.click();
  const board = page.getByRole("dialog", { name: "Разобрать на доске" });
  await expect(board).toBeFocused();
  await expect(board.getByRole("heading", { name: "2 + 2?" })).toBeVisible();
  await expect(board.getByText("Решили в среднем на 33% (проверено: 3)")).toBeVisible();
  await expect(board.getByRole("button", { name: "Назад" })).toBeDisabled();
  await expect(board.getByText("Правильный ответ")).toHaveCount(0);
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.getByRole("listitem").filter({ hasText: "Правильный ответ" })).toContainText("4");
  await board.getByRole("button", { name: "Далее" }).click();
  await expect(board.getByRole("button", { name: "Далее" })).toBeDisabled();
  // One answer still waits for the teacher, so no percentage is claimed.
  await expect(board.getByText("Процент не показан: не все ответы")).toBeVisible();
  await expect(board.getByText(/%|Астана/)).toHaveCount(0);
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.getByText("Астана", { exact: true })).toBeVisible();
  await expect(board).not.toContainText(/Айгерим|Болат|Дана|Алматы|город|school\.kz/);
  await page.keyboard.press("ArrowLeft");
  await expect(board.getByText("1 / 2")).toBeVisible();
  await expect(board.getByText("Правильный ответ")).toHaveCount(0);
  for (let i = 0; i < 6; i += 1) { await page.keyboard.press("Tab"); await expect(board.locator("button:focus")).toHaveCount(1); }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  expect(await board.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(board).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("the board shows every right answer and follows a presentation clicker", async ({ page }) => {
  await openResults(page);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Вариант B" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  const right = board.locator(".board-right");
  const show = board.getByRole("button", { name: "Показать ответ" });
  await show.click();
  await expect(right).toHaveText([/^18/, /^22/]);
  for (const option of await right.all()) await expect(option).toBeInViewport({ ratio: 1 });
  // The first PageDown only scrolls down the long question.
  await page.keyboard.press("PageDown");
  await expect.poll(() => board.evaluate(screen => screen.scrollTop + screen.clientHeight - screen.scrollHeight)).toBeGreaterThan(-1);
  await expect(board.getByText("1 / 3")).toBeVisible();
  await page.keyboard.press("PageDown");
  await expect(board.getByText("2 / 3")).toBeVisible();
  await show.click();
  await expect(right).toHaveText(["кот — мяу", "пёс — гав"]);
  await page.keyboard.press("PageDown");
  await expect(board.getByText("3 / 3")).toBeVisible();
  await expect(right).toHaveCount(0);
  await show.click();
  await expect(right).toHaveText(["один", "два", "три"]);
  await page.keyboard.press("PageUp");
  await expect(board.getByText("2 / 3")).toBeVisible();
});

for (const width of [320, 1366]) test(`after the answer the board shows how the class answered, ${width} px wide`, async ({ page }) => {
  await page.setViewportSize({ width, height: 768 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await openResults(page, [
    ...attempts.filter(({ variant_name }) => variant_name === "Variant A"),
    attempt("a4", "Ерлан", {}, [["q1", 0], ["q2", 0]], 0),
    { ...attempt("b1", "Айгерим", { s: ["18", "3"] }, [["s", 1 / 2 - 1 / 22]], 45.45), variant_name: "Variant B" },
    { ...attempt("b2", "Болат", { s: ["3"] }, [["s", 0]], 0), variant_name: "Variant B" },
  ]);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  const options = board.getByRole("listitem");
  const show = board.getByRole("button", { name: "Показать ответ" });
  await expect(options).toHaveText(["3", "4", "5"]);
  await expect(board.locator(".item-bar")).toHaveCount(0);
  await expect(board.getByText(/Выбрали|Без ответа/)).toHaveCount(0);
  await show.click();
  await expect(options).toHaveText([/^3\s*Выбрали: 2 из 4 \(50%\)$/, /^4\s*Правильный ответ\s*Выбрали: 1 из 4 \(25%\)$/, /^5\s*Выбрали: 0 из 4 \(0%\)$/]);
  await expect(board.getByText("Без ответа: 1", { exact: true })).toBeVisible();
  await expect(board.getByText("Можно было отметить несколько вариантов", { exact: false })).toHaveCount(0);
  await expect(board).not.toContainText(/Айгерим|Болат|Дана|Ерлан|school\.kz/);
  const bars = await board.locator(".item-bar").evaluateAll(all => all.map(bar => [bar.getAttribute("aria-hidden"), Math.round(bar.firstElementChild!.getBoundingClientRect().width / bar.getBoundingClientRect().width * 100)]));
  expect(bars).toEqual([["true", 50], ["true", 25], ["true", 0]]);
  expect(await board.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await board.getByRole("button", { name: "Скрыть ответ" }).click();
  await expect(options).toHaveText(["3", "4", "5"]);
  // Typed answers are never put on the board.
  await board.getByRole("button", { name: "Далее" }).click();
  await show.click();
  await expect(board.getByText("Астана", { exact: true })).toBeVisible();
  await expect(board.getByText(/Выбрали|Без ответа|Алматы/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Вариант B" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  await show.click();
  await expect(options.nth(2)).toHaveText(/^3\s*Выбрали: 2 из 2 \(100%\)$/);
  await expect(options.nth(17)).toHaveText(/^18\s*Правильный ответ\s*Выбрали: 1 из 2 \(50%\)$/);
  await expect(board.getByText("Можно было отметить несколько вариантов", { exact: false })).toHaveCount(1);
  await expect(board.getByText(/Без ответа/)).toHaveCount(0);
});

// Short options, sentences that leave room for the numbers on their line, and sentences that do not.
const capitals = [
  ["Алматы", "Астана", "Шымкент", "Семей"],
  ["Алматы, потому что в этом городе живёт больше всего людей", "Астана, потому что столицу перенесли туда в 1997 году", "Шымкент, потому что он ближе всего к южной границе", "Семей, потому что там родились многие известные поэты"],
  ["Алматы, потому что в этом городе живёт больше всего людей и там много университетов", "Астана, потому что столицу перенесли туда в 1997 году по указу Президента страны", "Шымкент, потому что этот город ближе всего к южной границе и к Узбекистану", "Семей, потому что в этом городе и рядом с ним родились многие известные поэты"],
];
for (const [width, height] of [[1280, 720], [1366, 768], [1920, 1080]]) for (const options of capitals) for (const explanation of ["Столица перенесена в 1997 году.", ""]) test(`the question and every count stay on a ${width} by ${height} projector after the answer, options of ${options[0].length} letters${explanation && " and an explanation"}`, async ({ page }) => {
  await page.setViewportSize({ width, height });
  await openResults(page, [attempt("a1", "Айгерим", { q3: options[0] }, [["q3", 0]], 0), attempt("a2", "Болат", {}, [["q3", 0]], 0)],
    [{ ...questions[0], id: "q3", question: "Какой город является столицей Казахстана?", options, correct_answer: options[1], explanation }]);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  await board.getByRole("button", { name: "Показать ответ" }).click();
  // What the bars at the top and the bottom cover is in the viewport for the browser, but not for the class.
  const top = await board.locator(".board-bar").first().evaluate(bar => bar.getBoundingClientRect().bottom);
  const bottom = await board.locator(".board-nav").evaluate(bar => bar.getBoundingClientRect().top);
  const edges = (name: string) => board.locator(name).evaluateAll(all => all.map(part => part.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
  const cards = await edges(".board-list li"), counts = await edges(".board-split > span"), bars = await edges(".board-split .item-bar");
  expect([cards.length, counts.length, bars.length]).toEqual([4, 4, 4]);
  for (const [i, [from, to]] of cards.entries()) {
    expect(from).toBeGreaterThanOrEqual(top);
    expect(to).toBeLessThanOrEqual(bottom);
    for (const [start, end] of [counts[i], bars[i]]) { expect(start).toBeGreaterThanOrEqual(from); expect(end).toBeLessThanOrEqual(to); }
  }
  expect((await edges("h2"))[0][0]).toBeGreaterThanOrEqual(top);
  // Sentences that wrap leave the explanation less room, but at least its label shows that it is there.
  if (explanation) expect((await edges(options === capitals[2] ? ".board-answer .board-mark" : ".board-answer p"))[0][1]).toBeLessThanOrEqual(bottom);
  expect(await board.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
});

test("on a phone the explanation shows up under long options after the answer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const options = ["Растение начнёт расти быстрее, потому что ему не мешает солнце", "Листья побледнеют, так как без света не образуется хлорофилл", "Ничего не изменится, ведь пищу растение получает через корни", "Корни отомрут первыми, а листья останутся зелёными надолго"];
  await openResults(page, [attempt("a1", "Айгерим", { q3: options[0] }, [["q3", 0]], 0), attempt("a2", "Болат", {}, [["q3", 0]], 0)],
    [{ ...questions[0], id: "q3", question: "Растение поставили в тёмный шкаф на неделю. Что с ним произойдёт?", options, correct_answer: options[1], explanation: "Хлорофилл образуется только на свету, поэтому без него листья теряют зелёный цвет." }]);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.locator(".board-split")).toHaveCount(4);
  const [top, bottom, label, right] = await board.evaluate(element => [".board-bar", ".board-nav", ".board-answer .board-mark", ".board-right"].map(name => element.querySelector(name)!.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]));
  expect(label[0]).toBeGreaterThanOrEqual(top[1]);
  expect(label[1]).toBeLessThanOrEqual(bottom[0]);
  expect(right[0]).toBeGreaterThanOrEqual(top[1]);
  expect(right[1]).toBeLessThanOrEqual(bottom[0]);
});

test("a browser that does not know :has() shows the answer and the counts too", async ({ page }) => {
  await withoutHas(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1366, height: 768 });
  await openResults(page);
  expect(await page.evaluate(() => { try { document.querySelector("body:has(main)"); return "known"; } catch (error) { return (error as Error).name; } })).toBe("SyntaxError");
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.locator(".board-split")).toHaveCount(3);
  // Each bar is laid out against its own card and not against the whole board.
  const inside = await board.locator("li").evaluateAll(all => all.map(card => {
    const own = card.getBoundingClientRect(), bar = card.querySelector(".item-bar")!.getBoundingClientRect();
    return getComputedStyle(card).position === "relative" && bar.top > own.top && bar.bottom < own.bottom && bar.left > own.left && bar.right < own.right;
  }));
  expect(inside).toEqual([true, true, true]);
  await board.getByRole("button", { name: "Скрыть ответ" }).click();
  await expect(board.locator(".board-split")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the bar under a formula does not cover it", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const options = ["$\\frac{a^2}{2}$", "$\\frac{1}{3}$", "$\\int_0^1 x\\,dx$"];
  await openResults(page, [attempt("a1", "Айгерим", { q3: options[0] }, [["q3", 0]], 0)], [{ ...questions[0], id: "q3", question: "Чему равно?", options, correct_answer: options[1] }]);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Показать ответ" }).click();
  const room = await page.locator(".board-option").evaluateAll(all => all.map(option =>
    option.querySelector(".item-bar")!.getBoundingClientRect().top - (option.querySelector(".board-mark") ?? option.firstElementChild!).getBoundingClientRect().bottom));
  expect(room).toHaveLength(3);
  for (const space of room) expect(space).toBeGreaterThan(0);
});

test("on a low screen the options win over the explanation: none of them hides behind a bar", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 560 });
  const options = capitals[2];
  await openResults(page, [attempt("a1", "Айгерим", { q3: options[0] }, [["q3", 0]], 0)],
    [{ ...questions[0], id: "q3", question: "Какой город является столицей Казахстана?", options, correct_answer: options[1], explanation: "Столица перенесена в 1997 году. ".repeat(8) }]);
  await page.getByRole("button", { name: "Показать аналитику" }).click();
  await page.getByRole("button", { name: "Разобрать на доске" }).click();
  const board = page.getByRole("dialog");
  await board.getByRole("button", { name: "Показать ответ" }).click();
  const [top, bottom, first, last] = await board.evaluate(element => [".board-bar", ".board-nav", "li:first-child", "li:last-child"].map(name => element.querySelector(name)!.getBoundingClientRect())
    .map((part, i) => i === 0 || i === 3 ? part.bottom : part.top));
  expect(first).toBeGreaterThanOrEqual(top);
  expect(last).toBeLessThanOrEqual(bottom);
});

test("AI suggestions are shown for checking and only saved by the teacher", async ({ page }) => {
  const calls = await openResults(page);
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Предложить оценки ИИ" }).click();
  await expect(page.getByText("ИИ предложил оценки для работ: 1.")).toBeVisible();
  expect(calls.reviews).toHaveLength(0);
  await page.locator("summary", { hasText: "Дана" }).click();
  await expect(page.getByText("Ответ верный по смыслу.")).toBeVisible();
  await page.getByRole("button", { name: "Подставить 50%" }).click();
  await expect(page.getByLabel("Итоговая оценка (%)")).toHaveValue("50");
  await page.getByRole("button", { name: "Сохранить проверку" }).click();
  await expect.poll(() => calls.reviews).toEqual([{ attempt_id: "a3", percentage: 50 }]);
});
