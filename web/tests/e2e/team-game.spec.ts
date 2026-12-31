import { expect, test, type Page } from "@playwright/test";

// A class competition over a whole test on the board, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "", correct_answer: "" };
const questions = [
  { ...base, id: "q1", type: "multiple_choice", question: "Столица Казахстана?", options: ["Алматы", "Астана", "Шымкент"], correct_answer: "Астана", explanation: "Астана стала столицей в 1997 году." },
  { ...base, id: "q2", type: "short_answer", question: "Сколько будет 6 × 7?", correct_answer: "42" },
  { ...base, id: "q3", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4"], correct_answers: ["2", "3"] },
];
const names = { ru: ["Провести на доске", "Играть командами"], kk: ["Тақтада өткізу", "Топпен ойнау"], en: ["Run on the board", "Play in teams"] };

async function openBoard(page: Page, locale: keyof typeof names = "ru", list: object[] = questions) {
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
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", title: "Разминка", topic: "Повторение", language: "russian", grade_level: "", status: "published", variants: { "Variant A": { title: "Проверка", instructions: "", questions: list } } } } }));
  await page.route("**/api/tests/t1/share", route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/tests/t1/attempts**", route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, total_pages: 0 } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.goto("/tests/t1");
  const [run, play] = names[locale];
  await page.getByRole("button", { name: run }).click();
  const board = page.getByRole("dialog", { name: run });
  return { seen, board, play: board.getByRole("button", { name: play }), button: (name: string) => board.getByRole("button", { name, exact: true }), scores: board.locator(".team-score") };
}

test("a class plays in teams from the choice of teams to the winner and once more", async ({ page }) => {
  const { seen, board, play, button, scores } = await openBoard(page);
  await play.click();
  await expect(board.getByRole("heading", { name: "Играть командами" })).toBeVisible();
  await expect(board).not.toContainText("Столица");
  await expect(board.getByRole("textbox")).toHaveCount(2);
  await button("4").click();
  await expect(board.getByRole("textbox")).toHaveCount(4);
  await button("3").click();
  await expect(button("3")).toHaveAttribute("aria-pressed", "true");
  await board.getByLabel("Команда 2").fill("Барыс");
  await button("Начать игру").click();

  await expect(board).toBeFocused();
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".team-name")).toHaveText(["Команда 1", "Барыс", "Команда 3"]);
  await expect(scores).toHaveText(["0", "0", "0"]);

  // After a click on a point Space still shows the answer, and the point is not given twice.
  await button("+1 очко: Барыс").click();
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toHaveCount(1);
  await expect(scores).toHaveText(["0", "1", "0"]);
  await button("+1 очко: Команда 1").dblclick();
  await expect(scores).toHaveText(["2", "1", "0"]);
  await button("−1 очко: Команда 1").click();
  await expect(scores).toHaveText(["1", "1", "0"]);
  await page.keyboard.press("ArrowRight");
  await button("+1 очко: Барыс").click();
  await page.keyboard.press("ArrowLeft");
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(scores).toHaveText(["1", "2", "0"]);

  // The game may end at any question; Back returns to that one, with the scores.
  await button("Завершить игру").click();
  await expect(board.getByRole("heading", { name: "Победитель: Барыс" })).toBeVisible();
  await expect(board.getByRole("listitem")).toHaveText([/1-е место.*Барыс.*2/, /2-е место.*Команда 1.*1/, /3-е место.*Команда 3.*0/]);
  await expect(scores).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(board.getByText("1 из 3")).toBeVisible();
  await button("+1 очко: Команда 1").click();
  for (let i = 0; i < 3; i++) await button("Далее").click();
  await expect(board.getByRole("heading", { name: "Первое место делят: Команда 1, Барыс" })).toBeVisible();
  await expect(board.getByRole("listitem")).toHaveText([/1-е место/, /1-е место/, /3-е место/]);
  await button("Назад").click();
  await expect(board.getByText("3 из 3")).toBeVisible();
  await button("Далее").click();

  await button("Сыграть ещё раз").click();
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(0);
  await expect(board.locator(".team-name")).toHaveText(["Команда 1", "Барыс", "Команда 3"]);
  await expect(scores).toHaveText(["0", "0", "0"]);
  await button("Завершить игру").click();
  await button("Вернуться к тесту").click();
  await expect(board).toHaveCount(0);
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("keys on the score buttons and in a team name do not turn the questions", async ({ page }) => {
  const { board, play, button, scores } = await openBoard(page);
  await play.focus();
  await page.keyboard.press("Enter");
  const name = board.getByLabel("Команда 1");
  while (!await name.evaluate(input => input === document.activeElement)) await page.keyboard.press("Tab");
  await page.keyboard.type("А Б");
  for (const key of ["ArrowLeft", "ArrowRight", "PageDown"]) await page.keyboard.press(key);
  await expect(name).toHaveValue("А Б");
  await page.keyboard.press("Enter");
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(0);

  const plus = button("+1 очко: А Б"), minus = button("−1 очко: А Б");
  await plus.focus();
  for (const key of ["Enter", "Space", "ArrowRight", "ArrowLeft"]) await page.keyboard.press(key);
  await expect(scores).toHaveText(["2", "0"]);
  await expect(plus).toBeFocused();
  await page.keyboard.down("Enter");
  for (let i = 0; i < 3; i++) await page.keyboard.down("Enter"); // held
  await page.keyboard.up("Enter");
  await expect(scores).toHaveText(["3", "0"]);
  await minus.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Space");
  await expect(scores).toHaveText(["0", "0"]);
  await expect(minus).toBeFocused();
  await expect(minus).toHaveAttribute("aria-disabled", "true");
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(board.locator(".board-right")).toHaveCount(0);
  await page.keyboard.press("PageDown"); // a presentation clicker goes on
  await expect(board.getByText("2 из 3")).toBeVisible();
});

test("the setup can be left, and a score is not lost to one wrong key or a reload", async ({ page }) => {
  const { seen, board, play, button, scores } = await openBoard(page);
  await play.click();
  await page.keyboard.press("Escape");
  await expect(play).toBeVisible();
  await play.click();
  await button("Отмена").click();
  await expect(board.getByText("1 из 3")).toBeVisible();
  await expect(scores).toHaveCount(0);
  await play.click();
  await button("Начать игру").click();
  await button("+1 очко: Команда 2").click();

  const asked: string[] = [];
  let leave = false;
  page.on("dialog", dialog => { asked.push(`${dialog.type()} ${dialog.message()}`); return leave ? dialog.accept() : dialog.dismiss(); });
  await page.keyboard.press("Escape");
  await button("Закрыть").click();
  await expect(scores).toHaveText(["0", "1"]);
  expect(asked).toEqual(Array(2).fill("confirm Счёт игры пропадёт. Закрыть доску?"));
  leave = true;
  await page.reload();
  expect(asked[2]).toMatch(/^beforeunload/);
  await expect(page.getByRole("button", { name: "Провести на доске" })).toBeEnabled();
  await expect(board).toHaveCount(0);
  await page.getByRole("button", { name: "Провести на доске" }).click();
  await expect(play).toBeVisible();
  await expect(scores).toHaveCount(0);
  await page.keyboard.press("Escape"); // no score, no question
  await expect(board).toHaveCount(0);
  expect(asked).toHaveLength(3);
  expect(seen).toEqual({ writes: [], errors: [] });
});

for (const locale of ["ru", "kk", "en"] as const) test(`four teams with long names fit a 360px phone (${locale})`, async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { board, play } = await openBoard(page, locale);
  const fits = async () => {
    expect(await board.evaluate(screen => Math.max(...[...screen.querySelectorAll("*")].map(part => part.getBoundingClientRect().right)))).toBeLessThanOrEqual(360);
    for (const button of await board.locator(".board-bar button").all()) await expect(button).toBeInViewport({ ratio: 1 });
  };
  await play.click();
  await board.locator(".tabs button").last().click();
  for (const input of await board.getByRole("textbox").all()) await input.fill("Достопримечательность-24");
  await fits();
  await board.locator("button[type=submit]").click();
  await expect(board.locator(".team-score")).toHaveCount(4);
  for (let i = 0; i < 12; i++) await board.locator(".team-plus").first().click();
  await expect(board.locator(".team-score").first()).toHaveText("12");
  await fits();
  await page.keyboard.press("Space");
  await expect(board.locator(".board-right")).toBeInViewport();
  await fits();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(board.locator(".team-ranking li")).toHaveCount(4);
  await fits();
});

const longOption = (letter: string) => `${letter}) Вариант ответа, который занимает на экране телефона несколько строк, потому что написан подробно`;
const long = { ...base, id: "long", type: "multiple_select", question: "Какие утверждения о реках и озёрах Казахстана верны? Выберите все подходящие.", options: [..."абвгд"].map(longOption), correct_answers: ["б", "д"].map(longOption) };
for (const [width, height, room] of [[360, 740, 300], [390, 844, 400], [844, 390, 180], [667, 375, 170], [1024, 768, 480], [1366, 768, 480], [1920, 1080, 700]])
  for (const count of [2, 3, 4]) test(`the scores of ${count} teams leave room for the question and the revealed answer at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { board, play } = await openBoard(page, "ru", [long]);
    await play.click();
    await board.locator(".tabs button", { hasText: String(count) }).click();
    for (const input of await board.getByRole("textbox").all()) await input.fill("Достопримечательность-24");
    await board.locator("button[type=submit]").click();
    const header = board.locator(".board-bar").first(), edges = () => page.evaluate(() => {
      const [top, bottom] = [...document.querySelectorAll(".board-bar")].map(bar => bar.getBoundingClientRect());
      const right = document.querySelector(".board-right")?.getBoundingClientRect();
      return { header: top.bottom, nav: bottom.top, first: right?.top ?? 0, end: right?.bottom ?? 0, rows: new Set([...document.querySelectorAll(".board-team")].map(team => team.getBoundingClientRect().top)).size };
    });
    const before = await edges();
    expect(before.nav - before.header).toBeGreaterThanOrEqual(room);
    if (width >= 640) expect(before.rows).toBe(1);
    await page.keyboard.press("Space");
    await expect(board.locator(".board-right")).toHaveCount(2);
    const after = await edges();
    expect(after.first).toBeGreaterThanOrEqual(after.header);
    expect(after.end).toBeLessThanOrEqual(after.nav);
    for (const score of await board.locator(".team-score").all()) await expect(score).toBeInViewport({ ratio: 1 });
    expect(await board.evaluate(screen => Math.max(...[...screen.querySelectorAll("*")].map(part => part.getBoundingClientRect().right)))).toBeLessThanOrEqual(width);
    // The keyboard finds the toolbar in sight even where it had scrolled away.
    await page.keyboard.press("Tab");
    await expect(header.getByRole("button", { name: "Завершить игру" })).toBeInViewport({ ratio: 1 });
  });
