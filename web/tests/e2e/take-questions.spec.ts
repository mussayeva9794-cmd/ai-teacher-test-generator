import { expect, test, type Page, type Route } from "@playwright/test";

// Questions from the teacher's other tests, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TARGET = "66666666-6666-4666-8666-666666666666";
const FRACTIONS = "77777777-7777-4777-8777-777777777777";
const MOTION = "88888888-8888-4888-8888-888888888888";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };

type Question = { id: string; type: string; question: string } & Record<string, unknown>;
const choice = (id: string, question: string, options: string[], correct: string, extra = {}): Question => ({ id, type: "multiple_choice", question, options, correct_answer: correct, explanation: "Пояснение", skill_tag: "дроби", ...extra });
const variant = (questions: Question[]) => ({ title: "Тест", instructions: "", questions });
const capital = choice("easy-1", "Столица Казахстана?", ["Алматы", "Астана"], "Астана");
const long = "Прочитайте условие внимательно и выберите дробь, которая равна сумме одной второй и одной четвёртой, если обе дроби сначала привести к общему знаменателю";
const speed = { id: "easy-1", type: "problem", question: "Машина едет {v} м/с. Какой путь она пройдёт за {t} с?", formula: "v*t", unit: "м", tolerance: 1, answer_kind: "number", variables: [{ name: "v", min: 5, max: 20, step: 1 }, { name: "t", min: 2, max: 9, step: 1 }], correct_answer: "", explanation: "", skill_tag: "путь" };
const row = (id: string, title: string, extra = {}) => ({ id, owner_id: teacher.id, title, topic: "", language: "russian", grade_level: "5 класс", status: "published", created_at: "2026-10-20T10:00:00Z", ...extra });

const target = row(TARGET, "Контрольная за четверть");
const fractions = {
  ...row(FRACTIONS, "Дроби", { status: "archived" }),
  variants: {
    "Variant A": variant([
      choice("easy-1", " Столица  Казахстана?", ["Астана", "Алматы"], "Астана"),
      choice("easy-2", long, ["3/4", "1/6", "2/6", "$\\frac{1}{8}$"], "3/4", { source_reference: "Учебник, с. 12" }),
      { id: "easy-3", type: "matching", question: "Сопоставьте дроби", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }], correct_answer: "", explanation: "", skill_tag: "" },
    ]),
    "Variant B": variant([
      choice("medium-1", "Сколько четвертей в целом?", ["2", "4"], "4"),
      { id: "medium-2", type: "ordering", question: "Расставьте по возрастанию", items: ["1/8", "1/4", "1/2"], correct_answer: "", explanation: "", skill_tag: "" },
    ]),
    "Variant C": variant([choice("hard-1", "Чему равна треть от 27?", ["9", "3"], "9")]),
    "Variant D": variant(Array.from({ length: 8 }, (_, i) => choice(`mixed-${i + 1}`, `Чему равно ${i + 2}/2?`, [`${i + 2}`, `${(i + 2) / 2}`], `${(i + 2) / 2}`))),
  },
};
const motion = { ...row(MOTION, "Қозғалыс", { language: "kazakh" }), variants: { "Variant A": variant([speed]) } };
const library = [motion, target, row("d", "Осень", { topic: "Диктант" }), fractions].map(({ variants: _variants, ...item }: Record<string, unknown>) => item);

type Setup = { tests?: unknown[]; questions?: Question[]; locale?: string; source?: (route: Route, id: string) => Promise<void> | undefined; list?: (route: Route) => Promise<void> | undefined };
async function openTest(page: Page, { tests = library, questions = [capital], locale = "ru", source, list }: Setup = {}) {
  const saves: { variants: Record<string, { questions: Question[] }> }[] = [], loads: string[] = [];
  const stored = { ...target, variants: Object.fromEntries(["A", "B", "C", "D"].map(letter => [`Variant ${letter}`, variant(letter === "A" ? questions : [choice(`q-${letter}`, `Вопрос ${letter}?`, ["да", "нет"], "да")])])) };
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route("**/api/tests", route => { loads.push("list"); return list?.(route) ?? route.fulfill({ json: { tests } }); });
  await page.route(/\/api\/tests\/[^/]+$/, route => {
    const id = route.request().url().split("/").pop()!;
    if (route.request().method() === "PATCH") { saves.push(route.request().postDataJSON()); return route.fulfill({ json: { test: { id, status: "published" } } }); }
    if (id === TARGET) return route.fulfill({ json: { test: stored } });
    loads.push(id);
    return source?.(route, id) ?? route.fulfill({ json: { test: id === MOTION ? motion : fractions } });
  });
  await page.route(`**/api/tests/${TARGET}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route(`**/api/tests/${TARGET}/attempts**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TARGET}`);
  await expect(page.locator(".question-editor").first()).toBeVisible();
  return { saves, loads, panel: page.locator(".take-questions") };
}
const openPanel = (page: Page) => page.getByRole("button", { name: "Взять из моих тестов" }).click();
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("questions of two tests are ticked, added to the open variant and saved as copies", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { saves, loads, panel } = await openTest(page);
  await openPanel(page);
  await expect(panel.getByRole("heading", { name: "Выберите тест" })).toBeFocused();
  // Neither this test nor the dictation; the language of this test comes first; the archive is labelled.
  await expect(panel.locator(".take-tests li")).toHaveCount(2);
  await expect(panel.locator(".take-tests li").first()).toContainText("Дроби5 класс · Русский");
  await expect(panel.locator(".take-tests li").first()).toContainText("Архив");
  await expect(panel.getByLabel("Найти тест")).toHaveCount(0);
  await noSideScroll(page);
  expect(loads).toEqual(["list"]);

  await panel.getByRole("button", { name: "Дроби" }).click();
  await expect(panel.getByRole("heading", { name: "Дроби" })).toBeFocused();
  const present = panel.getByRole("checkbox", { name: "Столица Казахстана? Уже в этом варианте" });
  await expect(present).toBeDisabled();
  await expect(present).not.toBeChecked();
  await expect(panel.locator(".take-list > li").nth(1).locator("ul li").first()).toHaveText("3/4 Правильный ответ");
  await expect(panel.locator(".take-list > li").nth(2).locator("ul li")).toHaveText(["1/2 — 0,5", "1/4 — 0,25"]);
  await expect(panel.getByRole("button", { name: "Добавить вопросы" })).toBeDisabled();
  await panel.getByRole("checkbox", { name: long }).focus();
  await page.keyboard.press("Space");
  await panel.getByRole("button", { name: "Вариант B" }).click();
  await panel.getByRole("checkbox", { name: "Расставьте по возрастанию" }).check();
  await expect(panel.getByRole("status")).toHaveText("Выбрано: 2");
  await noSideScroll(page);

  await panel.getByRole("button", { name: "Выбрать другой тест" }).click();
  await expect(panel.locator(".take-tests li").first()).toContainText("Выбрано: 2");
  await panel.getByRole("button", { name: "Қозғалыс" }).click();
  await expect(panel.locator(".notice")).toHaveText("Выбранный тест на другом языке: Қазақша. Вопросы добавятся как есть, без перевода.");
  await expect(panel.locator(".take-list li li")).toHaveText(["v*t м", "v: 5–20; t: 2–9"]);
  await panel.getByRole("checkbox").check();
  // Leaving for another tab of the page does not lose the ticks.
  await page.getByRole("button", { name: "Поделиться", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Вопросы", exact: true }).click();
  await openPanel(page);
  await panel.getByRole("button", { name: "Добавить 3 вопроса" }).click();

  await expect(page.locator(".page-notice")).toContainText("Вариант A: добавлено 3 вопроса. Проверьте и сохраните тест.");
  await expect(page.locator(".save-state")).toHaveClass(/dirty/);
  await expect(panel.getByRole("heading", { name: "Выберите тест" })).toBeFocused();
  await expect(panel.getByRole("heading", { name: "Выберите тест" })).toBeInViewport();
  await expect(page.locator(".question-editor")).toHaveCount(4);
  await panel.getByRole("button", { name: "Дроби" }).click();
  await expect(panel.getByRole("checkbox", { name: long })).toBeDisabled();
  await page.locator(".question-editor").nth(1).getByLabel("Формулировка").fill("Новая формулировка");
  await expect(panel.getByRole("checkbox", { name: long })).toBeEnabled();

  expect(saves).toHaveLength(0);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  const id = expect.stringMatching(/^manual-/);
  const { source_reference: _reference, ...sum } = fractions.variants["Variant A"].questions[1];
  const saved = saves[0].variants["Variant A"].questions;
  expect(saved).toEqual([capital, { ...sum, id, question: "Новая формулировка" }, { ...fractions.variants["Variant B"].questions[1], id }, { ...speed, id }]);
  expect(new Set(saved.map(question => question.id)).size).toBe(4);
  expect(saves[0].variants["Variant B"].questions).toHaveLength(1);
});

test("more questions than fit are explained, not dropped", async ({ page }) => {
  const { panel } = await openTest(page, { questions: Array.from({ length: 49 }, (_, i) => choice(`q${i}`, `Вопрос ${i}`, ["да", "нет"], "да")) });
  await openPanel(page);
  await panel.getByRole("button", { name: "Дроби" }).click();
  await panel.getByRole("checkbox", { name: "Столица" }).check();
  await panel.getByRole("checkbox", { name: "Сопоставьте" }).check();
  await expect(panel.getByRole("status")).toHaveText("Выбрано: 2. В варианте не больше 50 вопросов, свободных мест: 1. Снимите лишние отметки или удалите вопросы из варианта.");
  await expect(panel.getByRole("button", { name: "Добавить 2 вопроса" })).toBeDisabled();
  await panel.getByRole("checkbox", { name: "Сопоставьте" }).uncheck();
  await panel.getByRole("button", { name: "Добавить 1 вопрос" }).click();
  await expect(page.locator(".question-editor")).toHaveCount(50);
  await expect(panel.getByRole("status")).toContainText("свободных мест: 0");
});

test("a slow answer for a test already left does not replace the open one; failures can be retried", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let broken = true;
  const { panel } = await openTest(page, {
    list: route => broken ? route.fulfill({ status: 503, json: { error: "Could not load the test library." } }) : undefined,
    source: (route, id) => id === FRACTIONS ? gate.then(() => route.fulfill({ json: { test: fractions } })) : broken ? route.fulfill({ status: 503, json: { error: "Something unexpected." } }) : undefined,
  });
  await openPanel(page);
  await expect(panel.getByRole("alert")).toBeVisible();
  broken = false;
  await panel.getByRole("button", { name: "Повторить" }).click();
  await panel.getByRole("button", { name: "Дроби" }).click();
  await expect(panel.getByRole("status")).toHaveText("Загрузка...");
  await panel.getByRole("button", { name: "Выбрать другой тест" }).click();
  broken = true;
  await panel.getByRole("button", { name: "Қозғалыс" }).click();
  await expect(panel.getByRole("alert")).toHaveText("Не удалось загрузить вопросы теста.");
  broken = false;
  await panel.getByRole("button", { name: "Повторить" }).click();
  await expect(panel.getByRole("checkbox")).toHaveCount(1);
  const late = page.waitForResponse(`**/api/tests/${FRACTIONS}`);
  release();
  await late;
  await expect(panel.getByRole("heading", { name: "Қозғалыс" })).toBeVisible();
  await expect(panel.getByRole("checkbox")).toHaveCount(1);
});

test("a long list can be searched; without other tests the panel says so", async ({ page }) => {
  const many = ["Алгебра", "Биология", "Химия", "Физика"].map((title, i) => row(`t${i}`, title));
  const { panel } = await openTest(page, { tests: [...library, ...many] });
  await openPanel(page);
  await panel.getByLabel("Найти тест").fill("хим");
  await expect(panel.locator(".take-tests li")).toHaveCount(1);
  await expect(panel.getByRole("status")).toHaveText("Найден 1 тест");
  await panel.getByLabel("Найти тест").fill("зоология");
  await expect(panel.getByRole("status")).toContainText("По запросу «зоология» ничего не найдено");

  await page.route("**/api/tests", route => route.fulfill({ json: { tests: [target] } }));
  await page.reload();
  await openPanel(page);
  await expect(panel).toContainText("Других тестов с вопросами пока нет.");
});

test("a written work does not offer questions from tests", async ({ page }) => {
  const { panel } = await openTest(page, { questions: [{ id: "d", type: "dictation", dictation_mode: "dictation", question: "Напишите", correct_answer: "Кот спит.", explanation: "", skill_tag: "" }] });
  await expect(panel).toHaveCount(0);
});

for (const width of [360, 390]) {
  test(`four variants and a long title without spaces fit ${width} px, and the focus stays in sight`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    const name = "Дроби_5_класс_четверть_".repeat(5);
    const source = { ...fractions, title: name };
    const { panel } = await openTest(page, { tests: [target, { ...library[3], title: name }], source: route => route.fulfill({ json: { test: source } }) });
    await openPanel(page);
    const test = panel.locator(".take-tests button");
    await expect(test).toBeInViewport({ ratio: 1 });
    // The scrolling list leaves room for the ring around a focused test.
    const [list, item] = [(await panel.locator(".take-tests").boundingBox())!, (await test.boundingBox())!];
    for (const gap of [item.x - list.x, item.y - list.y, list.x + list.width - item.x - item.width]) expect(gap).toBeGreaterThanOrEqual(6);
    await noSideScroll(page);
    await test.click();
    await expect(panel.getByRole("checkbox")).toHaveCount(3);
    await noSideScroll(page);
    const right = await panel.evaluate(node => node.getBoundingClientRect().right);
    for (const part of [panel.locator(".take-add"), panel.locator(".take-add button"), panel.locator("h3"), panel.locator(".tabs")]) {
      const box = (await part.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(right);
    }
    expect(await panel.locator("h3").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
    const last = panel.getByRole("button", { name: "Вариант D" });
    await last.click();
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("checkbox")).toHaveCount(8);
    await noSideScroll(page);
    await last.focus();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      const box = panel.getByRole("checkbox").nth(i);
      await expect(box).toBeFocused();
      const [check, bar] = [(await box.boundingBox())!, (await panel.locator(".take-add").boundingBox())!];
      expect(check.y + check.height).toBeLessThanOrEqual(bar.y);
    }
    await page.keyboard.press("Space");
    await panel.getByRole("button", { name: "Добавить 1 вопрос" }).click();
    await expect(page.locator(".question-editor")).toHaveCount(2);
  });
}

for (const [width, height] of [[390, 844], [1280, 800]]) {
  test(`the focus ring is whole while the keyboard scrolls the test list at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const { panel } = await openTest(page, { tests: Array.from({ length: 13 }, (_, i) => row(`t${i}`, `Тест ${i + 1}`)) });
    await openPanel(page);
    const list = panel.locator(".take-tests"), items = list.getByRole("button");
    await expect(items).toHaveCount(13);
    expect(await list.evaluate(node => node.scrollHeight - node.clientHeight)).toBeGreaterThan(100);
    const ringFits = async (index: number) => {
      await expect(items.nth(index)).toBeFocused();
      // The ring is 3 px wide and 3 px away from the row.
      const [box, item] = [(await list.boundingBox())!, (await items.nth(index).boundingBox())!];
      expect(item.y - box.y).toBeGreaterThanOrEqual(6);
      expect(box.y + box.height - item.y - item.height).toBeGreaterThanOrEqual(6);
    };
    await panel.getByLabel("Найти тест").focus();
    for (let i = 0; i < 13; i++) {
      await page.keyboard.press("Tab");
      // Browsers let the keyboard stop at a scrolling box itself.
      if (!i && await list.evaluate(node => node === document.activeElement)) await page.keyboard.press("Tab");
      await ringFits(i);
    }
    for (let i = 11; i >= 0; i--) { await page.keyboard.press("Shift+Tab"); await ringFits(i); }
  });
}

// Set to a folder to look at the panel.
const shots = process.env.TAKE_SHOTS;
for (const [locale, width, name] of [["ru", 390, "Дроби"], ["ru", 1280, "Дроби"], ["kk", 390, "Дроби"]] as const) {
  test(`the panel fits the screen: ${locale} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { panel } = await openTest(page, { locale });
    await panel.getByRole("button").click();
    await expect(panel.locator(".take-tests li")).toHaveCount(2);
    await expect(panel.locator(".take-tests li").first()).toBeInViewport({ ratio: 1 });
    if (shots) await page.screenshot({ path: `${shots}/take-list-${locale}-${width}.png` });
    await panel.getByRole("button", { name }).click();
    await panel.getByRole("checkbox").nth(1).check();
    await panel.getByRole("checkbox").nth(2).check();
    await noSideScroll(page);
    const box = (await panel.locator(".take-add").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    if (shots) await page.screenshot({ path: `${shots}/take-${locale}-${width}.png` });
    if (shots) await panel.screenshot({ path: `${shots}/take-panel-${locale}-${width}.png` });
  });
}
