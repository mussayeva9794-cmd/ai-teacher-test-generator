import { expect, test, type Page } from "@playwright/test";

// A warm-up on the board from the weakest topics of a class, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const names = ["Әбдірахманова Іңкәр", "Жұмабекұлы Нұрсұлтан"];
const long = "Бөлімдері әртүрлі жай бөлшектерді қосу және азайту, ортақ бөлімге келтірудің тиімді тәсілдері";
const topic = (name: string, percent: number, hard: string[][]) => ({ name, percent, tests: 2, answers: 84, students: 28, weak: names, hard });
const topics = { works: 6, topics: [topic(long, 34, [["t1", "b"], ["gone", "x"]]), topic("Пайыздар", 52, [["t2", "p"]])], fine: [], few: [], minStudents: 3, unscored: 0, unlabelled: false, fullMarks: false, truncated: false };
const base = { explanation: "", correct_answer: "", type: "short_answer" };
const sum = { ...base, id: "b", type: "multiple_choice", skill_tag: long, question: "$\\frac{1}{2} + \\frac{1}{3}$ өрнегінің мәнін табыңыз", options: ["$\\frac{5}{6}$", "$\\frac{2}{5}$", "$\\frac{1}{6}$", "1"], correct_answer: "$\\frac{5}{6}$", explanation: "Ортақ бөлімі — 6." };
const t1 = [1, 2, 3, 4].map(n => ({ ...base, id: `a${n}`, skill_tag: long, question: `1/${n} бөлшегі неге тең?`, correct_answer: `${n}` }));
const percent = { ...base, id: "p", skill_tag: "Пайыздар", question: "200-дің 15 пайызы нешеге тең?", correct_answer: "30" };
const essay = { ...base, id: "b", type: "essay", skill_tag: long, question: "Моё лето", criteria: [{ name: "Содержание", points: 5 }] };
type Reply = { status?: number; questions?: object[] };
const good: Record<string, Reply> = { t1: { questions: [...t1, sum] }, t2: { questions: [percent] } };

async function openTopics(page: Page, tests: Record<string, Reply>, { width = 1280, height = 800, locale = "ru", second = false } = {}) {
  const seen = { tests: [] as string[], writes: [] as string[], errors: [] as string[] };
  page.on("pageerror", error => seen.errors.push(error.message));
  page.on("request", request => { if (request.method() !== "GET") seen.writes.push(request.url()); });
  await page.setViewportSize({ width, height });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [{ id: "c1", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: [] }].flatMap(row => [row, ...(second ? [{ ...row, id: "c2", name: "7Б" }] : [])]) } }));
  await page.route(/\/api\/classes\/c1\/progress/, route => route.fulfill({ json: topics }));
  await page.route("**/api/tests/*", route => {
    const id = new URL(route.request().url()).pathname.split("/").pop()!, { status = 200, questions } = tests[id] ?? { status: 404 };
    seen.tests.push(id);
    return route.fulfill({ status, json: questions ? { test: { id, variants: { "Variant A": { title: "", instructions: "", questions } } } } : { error: status === 404 ? "Test not found." : "Down" } });
  });
  await page.route(/\/api\/classes\/c2\/progress/, route => route.fulfill({ json: { ...topics, topics: [topic("Пайыздар", 52, [["t2", "p"]])] } }));
  await page.goto("/classes");
  await page.locator(".topic-groups button[aria-expanded]").first().click();
  await expect(page.locator(".topic-groups .item-stat")).toHaveCount(2);
  return seen;
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 0 && [...document.querySelectorAll(".board, .board-body")].every(part => part.scrollWidth <= part.clientWidth));

test("a teacher starts the warm-up from the class card, shows an answer, goes to the end and closes", async ({ page }) => {
  const seen = await openTopics(page, good);
  expect(seen.tests, "no test is loaded before the teacher asks").toEqual([]);
  const opener = page.getByRole("button", { name: "Разминка на доске" });
  await opener.click();
  const board = page.getByRole("dialog", { name: "Разминка на доске" });
  await expect(board).toBeFocused();
  expect(seen.tests.sort()).toEqual(["gone", "t1", "t2"]);

  // The question the class lost most on is first although it is the last one in its test.
  await expect(board.getByText("1 из 5")).toBeVisible();
  await expect(board.locator("h2 .katex")).toBeVisible();
  await expect(board.getByText(long)).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(0);
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.locator(".board-right")).toHaveCount(1);
  await expect(board.getByText("Ортақ бөлімі — 6.")).toBeVisible();
  await board.getByRole("button", { name: "Далее" }).click();
  await expect(board.getByRole("heading", { name: percent.question })).toBeVisible();
  await expect(board.getByText("Пайыздар")).toBeVisible();
  for (let i = 0; i < 5; i++) {
    for (const name of names) await expect(board).not.toContainText(name);
    await expect(board).not.toContainText("%");
    if (i < 4) await page.keyboard.press("ArrowRight");
  }
  await expect(board.getByRole("heading", { name: "Вопросы закончились" })).toBeVisible();
  await board.getByRole("button", { name: "Вернуться к классу" }).click();
  await expect(board).toHaveCount(0);
  await expect(opener).toBeFocused();

  // The sixth question is left for another warm-up; the tests are not loaded again.
  const other = page.getByRole("button", { name: "Другие вопросы" });
  await other.click();
  await expect(board.getByText("1 из 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(other).toBeFocused();
  await other.click();
  await expect(board.getByText("1 из 5")).toBeVisible();
  expect(seen).toEqual({ tests: ["gone", "t1", "t2"], writes: [], errors: [] });
});

test("without suitable questions the teacher is told so, and no board opens", async ({ page }) => {
  const seen = await openTopics(page, { t1: { questions: [essay] } });
  await page.getByRole("button", { name: "Разминка на доске" }).click();
  await expect(page.getByText("Подходящих вопросов не нашлось")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Другие вопросы" })).toHaveCount(0);
  expect(seen.errors).toEqual([]);
});

test("when no test could be opened, the teacher is not told that the questions do not fit", async ({ page }) => {
  await openTopics(page, {});
  await page.getByRole("button", { name: "Разминка на доске" }).click();
  await expect(page.getByText("Тесты по этим темам не удалось открыть.")).toBeVisible();
  await expect(page.getByText("Подходящих вопросов не нашлось")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a failed load is an error that can be tried again, and one failed test does not stop the rest", async ({ page }) => {
  const tests: Record<string, Reply> = { t1: { status: 503 }, t2: { status: 503 } };
  await openTopics(page, tests);
  const opener = page.getByRole("button", { name: "Разминка на доске" });
  await opener.click();
  await expect(page.locator(".topic-groups .error[role=alert]")).toHaveText("Не удалось загрузить вопросы для разминки.");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  tests.t2 = good.t2;
  await opener.click();
  await expect(page.getByRole("dialog").getByText("1 из 1")).toBeVisible();
  await expect(page.locator(".topic-groups .error")).toHaveCount(0);

  // What was missing is asked for again the next time; if nothing comes at all, what is already here is shown.
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  tests.t2 = { status: 503 };
  await opener.click();
  await expect(page.getByRole("dialog").getByText("1 из 1")).toBeVisible();
  await expect(page.locator(".topic-groups .error")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  tests.t1 = good.t1;
  await opener.click();
  await expect(page.getByRole("dialog").getByText("1 из 5")).toBeVisible();
});

/** Holds the answer for the first test until the returned function is called. */
async function hold(page: Page) {
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/tests/t1", async route => { await held; await route.fallback(); });
  return release;
}

test("with two classes only the warm-up started last opens", async ({ page }) => {
  const seen = await openTopics(page, good, { second: true });
  const release = await hold(page);
  await page.locator(".topic-groups button[aria-expanded]").nth(1).click();
  const openers = page.getByRole("button", { name: "Разминка на доске" });
  await expect(openers).toHaveCount(2);
  const [first, second] = [openers.first(), page.locator(".class-card").nth(1).getByRole("button", { name: "Разминка на доске" })];
  await first.click();
  await second.click();
  const board = page.getByRole("dialog");
  await expect(board.getByText("1 из 1")).toBeVisible();
  const answered = page.waitForResponse("**/api/tests/t1");
  release();
  await answered;
  await expect(page.locator(".class-card").first().getByRole("button", { name: "Разминка на доске", includeHidden: true })).toBeEnabled();
  await expect(board).toHaveCount(1);
  await expect(board.getByText("1 из 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(board).toHaveCount(0);
  await expect(second).toBeFocused();
  // The first class has its questions ready.
  await page.locator(".class-card").first().getByRole("button", { name: "Разминка на доске" }).click();
  await expect(board.getByText("1 из 5")).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.tests.filter(id => id === "t1")).toHaveLength(1);
});

test("the board does not come up over what the teacher has started meanwhile", async ({ page }) => {
  await openTopics(page, good);
  const release = await hold(page);
  await page.getByRole("button", { name: "Разминка на доске" }).click();
  const field = page.locator(".class-card textarea");
  await field.fill("new@school.kz");
  release();
  const opener = page.getByRole("button", { name: "Разминка на доске" });
  await expect(opener).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(field).toBeFocused();
  await opener.click();
  await expect(page.getByRole("dialog").getByText("1 из 5")).toBeVisible();
});

test("focus that stayed in a field since before the press does not hold the board back", async ({ page }) => {
  await openTopics(page, { ...good, t1: { status: 503 } });
  const field = page.locator(".class-card textarea"), opener = page.getByRole("button", { name: "Разминка на доске" });
  await field.focus();
  // Some browsers leave the focus where it was when a button is pressed.
  await opener.dispatchEvent("click");
  await expect(page.getByRole("dialog").getByText("1 из 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});

test("the button is busy while the questions load", async ({ page }) => {
  await openTopics(page, good);
  const release = await hold(page);
  await page.getByRole("button", { name: "Разминка на доске" }).click();
  await expect(page.getByRole("button", { name: "Подбираем вопросы" })).toBeDisabled();
  release();
  await expect(page.getByRole("dialog")).toBeVisible();
});

for (const [width, height, locale, name] of [[360, 740, "ru", "Разминка на доске"], [360, 740, "kk", "Тақтада ой қозғау"], [1280, 800, "ru", "Разминка на доске"], [1280, 800, "kk", "Тақтада ой қозғау"]] as const) test(`the card and the board fit at ${width}px in ${locale}`, async ({ page }) => {
  await openTopics(page, good, { width, height, locale });
  const opener = page.getByRole("button", { name });
  await opener.click();
  const board = page.getByRole("dialog", { name });
  await expect(board).toBeVisible();
  expect(await fits(page)).toBe(true);
  await board.locator(".board-nav .primary").click();
  await expect(board.locator(".board-right")).toHaveCount(1);
  expect(await fits(page)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(await fits(page)).toBe(true);
});
