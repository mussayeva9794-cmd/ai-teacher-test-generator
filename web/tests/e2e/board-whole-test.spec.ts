import { expect, test, type Page } from "@playwright/test";
import { withoutHas } from "./old-browser";

// A whole test on the classroom board, straight from the editor, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "choice", type: "multiple_choice", question: "Чему равно $\\frac{1}{2} + \\frac{1}{2}$?", options: ["2", "1", "0"], correct_answer: "1", explanation: "Две половины дают целое." };
const many = { ...base, id: "many", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const essay = { ...base, id: "essay", type: "essay", question: "Моё лето", correct_answer: "Секретные заметки", criteria: [{ name: "Содержание", points: 5 }] };
const pairs = { ...base, id: "pairs", type: "matching", question: "Кто чем занимался?", pairs: [{ left: "Абай", right: "поэт" }, { left: "Каныш Сатпаев", right: "геолог" }, { left: "Курмангазы", right: "композитор" }] };
const order = { ...base, id: "order", type: "ordering", question: "Расставьте по порядку", items: ["зерно", "росток", "колос"] };
const short = { ...base, id: "short", type: "short_answer", question: "Столица Казахстана?", correct_answer: "Астана" };
const wrap = (questions: object[]) => ({ title: "Проверка", instructions: "", questions });

async function openTest(page: Page, variants: Record<string, object>, locale = "ru") {
  const seen = { writes: [] as string[], errors: [] as string[] };
  page.on("pageerror", error => seen.errors.push(error.message));
  page.on("request", request => { if (request.method() !== "GET") seen.writes.push(`${request.method()} ${request.url()}`); });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/**", route => route.fulfill({ status: 404, json: { error: "Not mocked" } }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", title: "Разминка", topic: "Повторение", language: "russian", grade_level: "", status: "published", variants } } }));
  await page.route("**/api/tests/t1/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/tests/t1/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } }));
  const loaded = page.waitForResponse("**/api/classes");
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.goto("/tests/t1");
  await loaded;
  return seen;
}
const opener = (page: Page) => page.getByRole("button", { name: "Провести на доске" });
const onBoard = (page: Page) => page.getByRole("dialog", { name: "Провести на доске" });

test("a browser that does not know :has() shows the answers of the whole test", async ({ page }) => {
  await withoutHas(page);
  const seen = await openTest(page, { "Variant A": wrap([choice, many]) });
  await opener(page).click();
  const board = onBoard(page);
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.locator(".board-right")).toHaveText(/^1Правильный ответ$/);
  await expect(board.getByText("Две половины дают целое.")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toHaveCount(2);
  expect(seen.errors).toEqual([]);
});

test("a teacher runs a test nobody has taken, from the first question to the last screen", async ({ page }) => {
  const seen = await openTest(page, { "Variant A": wrap([choice, essay, many, short]) });
  await expect(page.getByText("На доску не попадёт вопрос № 2")).toBeVisible();
  await opener(page).click();
  const board = onBoard(page);
  await expect(board).toBeFocused();
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator("h2 .katex")).toBeVisible();
  await expect(board.getByRole("listitem")).toHaveText(["2", "1", "0"]);
  await expect(board.locator(".board-right, .board-mark, .board-answer")).toHaveCount(0);
  await expect(board).not.toContainText(/%|Решили|ученик|целое/);

  // Space opens and closes the answer, the arrows go on: the mouse is not needed.
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toHaveText(/^1Правильный ответ$/);
  // Nobody has taken it, so there is nothing to count.
  await expect(board.locator(".item-bar")).toHaveCount(0);
  await expect(board.getByText("Две половины дают целое.")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(board.getByText("Вопрос 3")).toBeVisible();
  await expect(board.getByText("2 из 3")).toBeVisible();
  await expect(board.getByText("Выберите все правильные ответы")).toBeVisible();
  await expect(board.locator(".board-right, .board-mark")).toHaveCount(0);

  // Back at a discussed question its answer is still open; the one ahead stays closed.
  await page.keyboard.press("ArrowLeft");
  await expect(board.locator(".board-right")).toHaveCount(1);
  await page.keyboard.press("ArrowRight");
  await expect(board.locator(".board-right")).toHaveCount(0);
  await page.keyboard.press("PageDown");
  await board.getByRole("button", { name: "Показать ответ" }).click();
  await expect(board.getByText("Астана", { exact: true })).toBeVisible();

  await board.getByRole("button", { name: "Далее" }).click();
  await expect(board.getByRole("heading", { name: "Вопросы закончились" })).toBeVisible();
  await expect(board).toBeFocused();
  await expect(board.getByRole("button", { name: "Далее" })).toBeDisabled();
  await expect(board.getByRole("button", { name: "Показать ответ" })).toHaveCount(0);
  for (const key of ["PageDown", "ArrowRight", "Space"]) await page.keyboard.press(key);
  await page.keyboard.press("PageUp");
  await expect(board.getByText("3 из 3")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await board.getByRole("button", { name: "Начать сначала" }).click();
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(0);
  await expect(board).toBeFocused();

  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await board.getByRole("button", { name: "Вернуться к тесту" }).click();
  await expect(board).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("pairs and sequences come shuffled until the answer is shown", async ({ page }) => {
  await openTest(page, { "Variant A": wrap([pairs, order]) });
  await opener(page).click();
  const board = onBoard(page), columns = board.locator(".board-columns > ol");
  await expect(columns.first().getByRole("listitem")).toHaveText(["Абай", "Каныш Сатпаев", "Курмангазы"]);
  await expect(columns.last().getByRole("listitem")).toHaveCount(3);
  await expect(columns.last().getByRole("listitem")).not.toHaveText(["поэт", "геолог", "композитор"]);
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toHaveText(["Абай — поэт", "Каныш Сатпаев — геолог", "Курмангазы — композитор"]);
  await page.keyboard.press("ArrowRight");
  await expect(board.getByRole("listitem")).toHaveCount(3);
  await expect(board.getByRole("listitem")).not.toHaveText(["зерно", "росток", "колос"]);
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toHaveText(["зерно", "росток", "колос"]);
});

test("the board shows unsaved edits of the open variant; Back and Escape keep them", async ({ page }) => {
  const seen = await openTest(page, { "Variant A": wrap([choice]), "Variant B": wrap([short, many]) });
  await page.getByRole("button", { name: "Вариант B" }).click();
  await page.getByLabel("Формулировка").first().fill("Главный город страны?");
  await page.getByLabel("Формулировка").nth(1).fill("");
  await expect(page.getByText("На доску не попадёт вопрос № 2")).toBeVisible();
  await opener(page).click();
  const board = onBoard(page);
  await expect(board.getByRole("heading", { name: "Главный город страны?" })).toBeVisible();
  await expect(board.getByText("Вариант B · Вопрос 1")).toBeVisible();
  await expect(board.getByText("1 из 1")).toBeVisible();
  const kept = async () => {
    await expect(board).toHaveCount(0);
    await expect(page).toHaveURL(/\/tests\/t1$/);
    await expect(opener(page)).toBeFocused();
    await expect(page.getByLabel("Формулировка").first()).toHaveValue("Главный город страны?");
    await expect(page.getByText("Есть несохранённые изменения")).toBeVisible();
  };
  await page.goBack();
  await kept();
  await opener(page).click();
  await expect(board).toBeFocused();
  await page.keyboard.press("Escape");
  await kept();
  // The student preview still opens as its own layer.
  await page.getByRole("button", { name: "Посмотреть как ученик" }).click();
  await expect(page.getByRole("dialog", { name: "Посмотреть как ученик" })).toBeVisible();
  await expect(board).toHaveCount(0);
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("after a mouse click Space shows the answer, after a key press it presses the same button", async ({ page }) => {
  await openTest(page, { "Variant A": wrap([choice, many, short]) });
  await opener(page).click();
  const board = onBoard(page), next = board.getByRole("button", { name: "Далее" });
  await next.click();
  await expect(board).toBeFocused();
  await page.keyboard.press("Space");
  await expect(board.getByText("2 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(2);
  await board.getByRole("button", { name: "Назад" }).click();
  await page.keyboard.press("Space");
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(1);
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(next).toBeFocused();
  await page.keyboard.press("Space");
  await expect(board.getByText("3 из 3")).toBeVisible();
});

test("neither a reload nor Forward opens the board over another variant", async ({ page }) => {
  await openTest(page, { "Variant A": wrap([essay]), "Variant B": wrap([short]) });
  const variant = (letter: string) => page.getByRole("button", { name: `Вариант ${letter}` });
  await variant("B").click();
  await opener(page).click();
  await expect(onBoard(page)).toBeVisible();
  await page.reload();
  await variant("B").click();
  await expect(opener(page)).toBeEnabled();
  await expect(onBoard(page)).toHaveCount(0);

  // The entry left by the reload does not get in the way of the next opening.
  await opener(page).click();
  await expect(onBoard(page)).toBeVisible();
  await page.goBack();
  await expect(onBoard(page)).toHaveCount(0);
  await variant("A").click();
  await page.goForward();
  await variant("B").click();
  await expect(opener(page)).toBeEnabled();
  await expect(onBoard(page)).toHaveCount(0);
});

test("without suitable questions there is nothing to run", async ({ page }) => {
  const seen = await openTest(page, { "Variant A": wrap([essay]), "Variant B": wrap([{ ...short, correct_answer: "" }]) });
  await expect(page.getByRole("button", { name: "Посмотреть как ученик" })).toBeVisible();
  await expect(opener(page)).toHaveCount(0);
  await expect(page.getByText(/на доску/)).toHaveCount(0);
  // A question still being written: the button waits for it, and the line says why.
  await page.getByRole("button", { name: "Вариант B" }).click();
  await expect(opener(page)).toBeDisabled();
  await expect(page.getByText("На доску не попадёт вопрос № 1")).toBeVisible();
  expect(seen.errors).toEqual([]);
});

for (const [locale, name, show, next] of [["ru", "Провести на доске", "Показать ответ", "Далее"], ["kk", "Тақтада өткізу", "Жауабын көрсету", "Келесі"], ["en", "Run on the board", "Show the answer", "Next"]]) {
  test(`the board fits a 360px phone and keeps its buttons in sight (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    const long = { ...choice, id: "long", question: "Прочитайте условие задачи внимательно. ".repeat(30), options: ["Достопримечательность".repeat(4), "1", "0"] };
    await openTest(page, { "Variant A": wrap([long, essay, pairs]), "Variant B": wrap([essay]) }, locale);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole("button", { name }).click();
    const board = page.getByRole("dialog", { name });
    const fits = async () => {
      expect(await board.evaluate(screen => screen.scrollWidth - screen.clientWidth)).toBeLessThanOrEqual(0);
      for (const button of await board.locator(".board-bar button").all()) await expect(button).toBeInViewport({ ratio: 1 });
    };
    await fits();
    await board.getByRole("button", { name: show }).click();
    await expect(board.locator(".board-right")).toBeInViewport();
    await fits();
    await board.getByRole("button", { name: next }).click();
    await fits();
    await board.getByRole("button", { name: next }).click();
    await expect(board.locator(".board-done")).toBeVisible();
    await fits();
  });
}
