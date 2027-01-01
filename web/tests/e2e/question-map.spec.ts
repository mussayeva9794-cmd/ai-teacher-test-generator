import { expect, test, type Page } from "@playwright/test";

// The map of questions and the mark to return later, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ viewport: { width: 360, height: 740 } });

const user = {
  id: "student-1", aud: "authenticated", role: "authenticated", email: "student@example.com",
  app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик Тестов" }, created_at: "2026-10-01T00:00:00Z",
};
const make = (count: number, type = "short_answer") => Array.from({ length: count }, (_, i) => ({ id: `q${i + 1}`, type, question: `Задание номер ${i + 1}`, skill_tag: "" }));

type Options = { one?: boolean; strict?: boolean; lang?: string; answers?: Record<string, unknown>; questions?: object[] };
async function openTest(page: Page, { one = false, strict = false, lang = "ru", answers = {}, questions = make(6) }: Options = {}) {
  const sent: { path: string; body: unknown }[] = [];
  const now = () => new Date().toISOString();
  await page.context().addCookies([{ name: "mugalim_lang", value: lang, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route(url => url.pathname.startsWith("/api/share/"), route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") sent.push({ path: path.split("/").at(-1)!, body: route.request().postDataJSON() });
    if (path.endsWith("/events")) return route.fulfill({ json: { leaves: 0, locked: false, server_now: now() } });
    if (path.endsWith("/draft")) return route.fulfill({ json: { saved_at: now() } });
    if (path.endsWith("/submit")) return route.fulfill({ json: { percentage: null } });
    return route.fulfill({ json: {
      submitted: false, title: "Дроби", topic: "Повторение", language: "kazakh", variant_name: "Variant A",
      variant: { instructions: "", questions }, answers, closes_at: null, saved_at: now(), server_now: now(), question_count: questions.length,
      settings: { one_question_at_a_time: one, reveal_score: false, strict_mode: strict, leave_limit: strict ? 2 : null, question_seconds: 0 },
      ...(strict ? { student_label: "Ученик", integrity: { leaves: 0, locked: false }, strict_progress: { current_index: 0, question_started_at: now(), finished: false } } : {}),
    } });
  });
  await page.goto("/s/map-token");
  await expect(page.locator("section.student-card").first()).toBeVisible();
  return sent;
}

const map = (page: Page) => page.getByRole("navigation", { name: "Карта вопросов" });
const chip = (page: Page, name: string) => map(page).getByRole("button", { name, exact: true });
const mark = (page: Page, n: number) => page.getByRole("button", { name: new RegExp(`Вопрос ${n} из`) });
const title = (page: Page, n: number) => page.getByRole("heading", { name: `Задание номер ${n}`, exact: true });
const review = (page: Page) => page.getByRole("button", { name: "Проверить и завершить" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Подтвердите отправку" });

async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const outside = [...document.querySelectorAll("main *")].filter(node => {
      const box = node.getBoundingClientRect(), card = node.parentElement!.closest(".panel")?.getBoundingClientRect();
      return !node.closest(".sr-only") && box.width > 0 && (box.left < -1 || box.right > (card?.right ?? width) + 1);
    }).map(node => `${node.tagName}.${node.className}`);
    return { scroll: document.documentElement.scrollWidth - width, outside };
  })).toEqual({ scroll: 0, outside: [] });
}

test("all questions at once: the map shows the states and a tap leads to the question", async ({ page }) => {
  const sent = await openTest(page, { answers: { q1: "да", q3: "" } });
  await expect(map(page).getByRole("button")).toHaveText(["1", "2", "3", "4", "5", "6"]);
  await expect(chip(page, "Вопрос 1, есть ответ")).toBeVisible();
  await expect(chip(page, "Вопрос 3, нет ответа")).toBeVisible();
  await expect(map(page).locator("[aria-current]")).toHaveCount(0);

  await chip(page, "Вопрос 5, нет ответа").click();
  await expect(title(page, 5)).toBeFocused();
  await expect(title(page, 5)).toBeInViewport();
  // The next Tab stop is inside this question, so the answer is one step away.
  await page.keyboard.press("Tab");
  await expect(page.locator("section.student-card").nth(4).getByLabel("Ваш ответ")).toBeFocused();
  await page.keyboard.type("нет");
  await expect(chip(page, "Вопрос 5, есть ответ")).toHaveCount(1);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Delete");
  await expect(chip(page, "Вопрос 5, нет ответа")).toHaveCount(1);

  // The states differ in shape, not only in colour.
  await mark(page, 2).click();
  const look = (name: string) => chip(page, name).evaluate(node => { const style = getComputedStyle(node); return [style.borderTopStyle, style.textDecorationLine, style.backgroundColor === "rgba(0, 0, 0, 0)" ? "outline" : "filled"]; });
  expect(await look("Вопрос 1, есть ответ")).toEqual(["solid", "none", "filled"]);
  expect(await look("Вопрос 3, нет ответа")).toEqual(["solid", "none", "outline"]);
  expect(await look("Вопрос 2, нет ответа, отмечен")).toEqual(["dashed", "underline", "outline"]);
  expect(sent.filter(({ path }) => path !== "draft")).toEqual([]);
});

test("one at a time: the map switches questions and keeps the answers and the marks", async ({ page }) => {
  await openTest(page, { one: true });
  await expect(chip(page, "Вопрос 1, нет ответа")).toHaveAttribute("aria-current", "true");
  await page.getByLabel("Ваш ответ").fill("да");
  await mark(page, 1).click();
  await expect(mark(page, 1)).toHaveAttribute("aria-pressed", "true");
  // The name is stable: only the pressed state, the border and the chip change.
  await expect(mark(page, 1)).toHaveAccessibleName("Вернуться позже. Вопрос 1 из 6");
  await expect(mark(page, 1)).toHaveText("Вернуться позже");
  await expect(mark(page, 1)).toHaveCSS("border-top-style", "dashed");
  await expect(chip(page, "Вопрос 1, есть ответ, отмечен")).toBeVisible();

  await chip(page, "Вопрос 4, нет ответа").click();
  await expect(title(page, 4)).toBeFocused();
  await expect(title(page, 4)).toBeInViewport();
  await expect(map(page).locator("[aria-current]")).toHaveText("4");
  await expect(mark(page, 4)).toHaveAttribute("aria-pressed", "false");
  await expect(mark(page, 4)).toHaveAccessibleName("Вернуться позже. Вопрос 4 из 6");
  await expect(mark(page, 4)).toHaveCSS("border-top-style", "solid");
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(map(page).locator("[aria-current]")).toHaveText("5");

  await chip(page, "Вопрос 1, есть ответ, отмечен").click();
  await expect(page.getByLabel("Ваш ответ")).toHaveValue("да");
  await mark(page, 1).click();
  await expect(mark(page, 1)).toHaveAttribute("aria-pressed", "false");
  await expect(chip(page, "Вопрос 1, есть ответ")).toBeVisible();
});

test("an answer that was taken back is empty in the map, in the count and in the dialog, and is still sent as it is", async ({ page }) => {
  const sent = await openTest(page, { questions: [
    { id: "q1", type: "multiple_select", question: "Выберите чётные", options: ["2", "3", "4"], skill_tag: "" },
    { id: "q2", type: "matching", question: "Соотнесите", pairs: [{ left: "1/2", right: "" }, { left: "1/4", right: "" }], match_options: ["0,5", "0,25"], skill_tag: "" },
  ] });
  const tick = page.getByRole("checkbox", { name: "2" }), pair = page.getByLabel("1/2");
  await tick.check();
  await pair.selectOption("0,5");
  await expect(chip(page, "Вопрос 1, есть ответ")).toBeVisible();
  await expect(chip(page, "Вопрос 2, есть ответ")).toBeVisible();
  await expect(page.getByText("2 из 2 ответов")).toBeVisible();
  await tick.uncheck();
  await pair.selectOption("");
  await expect(chip(page, "Вопрос 1, нет ответа")).toBeVisible();
  await expect(chip(page, "Вопрос 2, нет ответа")).toBeVisible();
  await expect(page.getByText("0 из 2 ответов")).toBeVisible();
  await review(page).click();
  await expect(dialog(page).getByRole("group", { name: "Нет ответа" }).getByRole("button")).toHaveText(["1", "2"]);
  await dialog(page).getByRole("button", { name: "Да, отправить" }).click();
  await expect(page.getByRole("heading", { name: "Работа отправлена" })).toBeVisible();
  expect(sent.at(-1)).toEqual({ path: "submit", body: { answers: { q1: [], q2: { "1/2": "" } } } });
});

test("with forced colours the filled, the empty and the open chip still differ", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await openTest(page, { one: true, answers: { q1: "да", q2: "да" } });
  const look = (name: string) => chip(page, name).evaluate(node => { const style = getComputedStyle(node); return { fill: style.backgroundColor, text: style.color, outline: style.outlineStyle }; });
  const open = await look("Вопрос 1, есть ответ"), answered = await look("Вопрос 2, есть ответ"), empty = await look("Вопрос 3, нет ответа");
  expect(answered.fill).not.toBe(empty.fill);
  expect(answered.text).not.toBe(answered.fill);
  expect([open.outline, answered.outline, empty.outline]).toEqual(["double", "none", "none"]);
});

for (const one of [false, true]) {
  test(`the dialog lists what is left and leads there (${one ? "one at a time" : "all at once"})`, async ({ page }) => {
    const sent = await openTest(page, { one, answers: { q1: "а", q2: "б", q4: "в", q6: "г" } });
    if (one) await chip(page, "Вопрос 2, есть ответ").click();
    await mark(page, 2).click();
    if (one) await chip(page, "Вопрос 6, есть ответ").click();
    await review(page).click();
    if (one) {
      // The dialog takes the place of the map, so on a phone it is not pushed below the screen.
      await expect(map(page)).toHaveCount(0);
      const button = (await review(page).boundingBox())!, box = (await dialog(page).boundingBox())!;
      expect(box.y - button.y - button.height).toBeLessThan(30);
    }
    const empty = dialog(page).getByRole("group", { name: "Нет ответа" }).getByRole("button");
    const marked = dialog(page).getByRole("group", { name: "Отмечено" }).getByRole("button");
    await expect(empty).toHaveText(["3", "5"]);
    await expect(marked).toHaveText(["2"]);
    await empty.last().click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(title(page, 5)).toBeFocused();
    await expect(title(page, 5)).toBeInViewport();
    const card = one ? page.locator("section.student-card") : page.locator("section.student-card").nth(4);
    await card.getByLabel("Ваш ответ").fill("д");
    // Marks stay on the screen: the server gets the answers and nothing else.
    await expect.poll(() => sent.at(-1)).toEqual({ path: "draft", body: { answers: { q1: "а", q2: "б", q4: "в", q6: "г", q5: "д" } } });
    if (one) await chip(page, "Вопрос 6, есть ответ").click();
    await review(page).click();
    await expect(empty).toHaveText(["3"]);
    await dialog(page).getByRole("button", { name: "Да, отправить" }).click();
    await expect(page.getByRole("heading", { name: "Работа отправлена" })).toBeVisible();
    expect(sent.at(-1)).toEqual({ path: "submit", body: { answers: { q1: "а", q2: "б", q4: "в", q6: "г", q5: "д" } } });
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/mark/i);
  });
}

test("with every question answered and nothing marked the dialog has no lists", async ({ page }) => {
  await openTest(page, { questions: make(2), answers: { q1: "а", q2: "б" } });
  await review(page).click();
  await expect(dialog(page).getByRole("group")).toHaveCount(0);
  await expect(dialog(page).getByRole("button")).toHaveText(["Вернуться к ответам", "Да, отправить"]);
});

for (const [name, options] of Object.entries<Options>({
  "a strict test": { strict: true, one: true },
  "a test with one question": { questions: make(1) },
  "a written work": { questions: make(1, "essay") },
  "several written works": { questions: make(2, "essay") },
})) {
  test(`${name} has no map and no marks`, async ({ page }) => {
    await openTest(page, options);
    await expect(map(page)).toHaveCount(0);
    await expect(page.locator(".question-chip, .mark-toggle, .question-title[tabindex]")).toHaveCount(0);
    if (options.strict) return;
    await review(page).click();
    await expect(dialog(page)).toBeVisible();
    await expect(page.locator(".question-chip")).toHaveCount(0);
  });
}

for (const lang of ["ru", "kk", "en"]) {
  test(`40 questions fit a phone with easy targets and any text size (${lang})`, async ({ page }) => {
    for (const one of [false, true]) {
      await openTest(page, { one, lang, questions: make(40), answers: { q1: "а" } });
      const button = page.locator(".question-map button");
      await expect(button).toHaveCount(40);
      await page.locator(".mark-toggle").first().click();
      if (one) await button.last().click();
      for (const size of ["normal", "xlarge"]) {
        await page.evaluate(value => { document.documentElement.dataset.textSize = value; }, size);
        for (const [width, asking] of [[320, false], [360, false], [360, true], [320, true]] as const) {
          // The first button of the dialog goes back to the answers.
          if (asking !== await page.getByRole("dialog").isVisible()) await page.locator(asking ? "main > .btn.primary, main > .row > .btn.primary" : "[role=dialog] > .row .btn").first().click();
          await page.setViewportSize({ width, height: 740 });
          await expectNoOverflow(page);
          const small = await page.locator("button.question-chip, .mark-toggle").evaluateAll(nodes => nodes.filter(node => { const box = node.getBoundingClientRect(); return box.width < 43.9 || box.height < 43.9; }).length);
          expect(small).toBe(0);
        }
      }
    }
  });
}
