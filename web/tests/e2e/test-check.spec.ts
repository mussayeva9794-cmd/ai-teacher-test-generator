import { expect, test, type Page } from "@playwright/test";

// Advice on a variant before it is handed out, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "99999999-9999-4999-8999-999999999999";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
type Question = { id: string; type: string; question: string } & Record<string, unknown>;
const choice = (id: string, question: string, options: string[], extra = {}): Question => ({ id, type: "multiple_choice", question, options, correct_answer: options[0], explanation: "Пояснение", skill_tag: "география", ...extra });
const dictation: Question = { id: "d", type: "dictation", dictation_mode: "dictation", question: "Напишите", correct_answer: "Кот спит.", explanation: "", skill_tag: "" };
const flawed = [
  choice("q1", "Столица Казахстана?", ["Астана", "Алматы", "Шымкент", "Актау"]),
  choice("q2", "Почему листья зелёные?", ["Потому что в их клетках много хлорофилла", "Из-за воды", "Из-за почвы", "Из-за ветра"], { explanation: "" }),
  dictation,
  choice("q4", "Почему день сменяет ночь?", ["Потому что Земля вращается вокруг своей оси", "Из-за Луны", "Из-за ветра", "Из-за облаков"]),
  choice("q5", "Какой город является столицей Казахстана?", ["Астана", "Тараз", "Алматы", "Семей"]),
  choice("q6", "Почему лёд плавает?", ["Потому что его плотность меньше плотности воды", "Он холодный", "Он белый", "Он твёрдый"], { skill_tag: "" }),
  choice("q7", "Почему море солёное?", ["Потому что реки приносят в него растворённые соли", "Из-за рыб", "Из-за песка", "Из-за волн"]),
];
const fine = [choice("q1", "Столица Казахстана?", ["Астана", "Алматы", "Шымкент"]), choice("q2", "Самая длинная река страны?", ["Иртыш", "Чу", "Или"])];
const variant = (questions: Question[]) => ({ title: "География", instructions: "", questions });

async function open(page: Page, lists: Question[][], locale = "ru") {
  const saves: { variants: Record<string, { questions: Question[] }> }[] = [];
  const stored = { id: TEST_ID, owner_id: teacher.id, title: "География", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: Object.fromEntries(lists.map((list, i) => [`Variant ${"ABCD"[i]}`, variant(list)])) };
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => {
    if (route.request().method() === "PATCH") { saves.push(route.request().postDataJSON()); return route.fulfill({ json: { test: { id: TEST_ID, status: "published" } } }); }
    return route.fulfill({ json: { test: stored } });
  });
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  await expect(page.locator(".question-editor").first()).toBeVisible();
  return { saves, panel: page.locator(".test-check"), button: page.getByRole("button", { name: "Проверить перед выдачей" }) };
}
const card = (page: Page, number: number) => page.getByRole("group", { name: `Вопрос ${number}`, exact: true });
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

for (const width of [360, 1280]) {
  test(`remarks name the questions and lead to them at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { panel, button } = await open(page, [flawed, fine]);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(panel.getByRole("status")).toHaveCount(0);
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(panel.getByRole("status")).toHaveText("Вариант A: 5 замечаний");
    const remarks = panel.locator("li");
    await expect(remarks.nth(0)).toContainText("Один и тот же вопрос встречается несколько раз, возможно, другими словами.");
    await expect(remarks.nth(0).getByRole("button")).toHaveText(["1", "5"]);
    await expect(remarks.nth(1)).toContainText("Правильный ответ заметно длиннее остальных: 4 из 6 вопросов");
    await expect(remarks.nth(1).getByRole("button")).toHaveText(["2", "4", "6", "7"]);
    await expect(remarks.nth(2)).toContainText("под номером 1: 6 из 6 вопросов");
    await expect(remarks.nth(3)).toContainText("Нет объяснения: 1 из 6 вопросов.");
    await expect(remarks.nth(4)).toContainText("Не указана тема: 1 из 6 вопросов.");
    await expect(panel).toContainText("Вопрос № 3 проверен только на буквы из другого алфавита:");
    await expect(panel).toContainText("Факты программа не проверяет");
    await noSideScroll(page);
    for (const jump of await remarks.getByRole("button").all()) {
      const box = (await jump.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }

    // By keyboard, to a question far below: it gets the focus and stands clear of the sticky bar.
    await remarks.nth(1).getByRole("button", { name: "Перейти к вопросу 6" }).focus();
    await page.keyboard.press("Enter");
    await expect(card(page, 6)).toBeFocused();
    await expect(card(page, 6).getByText("Вопрос 6", { exact: true })).toBeInViewport();
    const [bar, target] = [(await page.locator(".save-bar").boundingBox())!, (await card(page, 6).boundingBox())!];
    expect(target.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(target.y).toBeLessThan(400);
    // Tab goes on inside the question.
    await page.keyboard.press("Tab");
    await expect(card(page, 6).locator(":focus")).toHaveCount(1);
    await expect(card(page, 6)).not.toHaveAttribute("tabindex");
  });
}

test("the remarks follow the edits and the open variant, and nothing stops the save", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  const { saves, panel, button } = await open(page, [flawed, fine]);
  await button.click();
  await card(page, 2).getByLabel("Объяснение").fill("Хлорофилл отражает зелёный свет.");
  await card(page, 6).getByLabel("Тема вопроса").fill("физика");
  await expect(panel.getByRole("status")).toHaveText("Вариант A: 3 замечания");
  // The numbers move with the questions.
  await card(page, 1).getByRole("button", { name: "Ниже: Вопрос 1" }).click();
  await expect(panel.locator("li").first().getByRole("button")).toHaveText(["2", "5"]);
  await card(page, 1).getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(panel.locator("li").first().getByRole("button")).toHaveText(["1", "4"]);
  await expect(panel).toContainText("Вопрос № 2 проверен только на буквы из другого алфавита:");
  await panel.getByRole("button", { name: "Перейти к вопросу 4" }).first().click();
  await expect(card(page, 4)).toBeFocused();
  await expect(card(page, 4).getByLabel("Формулировка")).toHaveValue("Какой город является столицей Казахстана?");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].variants["Variant A"].questions.find(({ id }) => id === "q6")?.skill_tag).toBe("физика");

  await page.getByRole("button", { name: "Вариант B", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Вариант B: повторов, подсказок в вариантах ответа, пропущенных объяснений и тем, букв из другого алфавита не найдено.");
  await expect(panel).toContainText("верны ли вопросы и ответы, решаете вы");
  await expect(panel.locator("li")).toHaveCount(0);
});

test("a topic typed but not saved goes to AI with the question and stays on the new one", async ({ page }) => {
  page.on("dialog", dialog => void dialog.accept());
  await open(page, [flawed]);
  const sent: Record<string, unknown>[] = [];
  await page.route(`**/api/tests/${TEST_ID}/regenerate`, route => {
    const body = route.request().postDataJSON();
    sent.push(body);
    return route.fulfill({ json: { question: { ...flawed[5], id: "q6-new", question: "Почему айсберг плавает?", skill_tag: body.skill_tag } } });
  });
  await card(page, 6).getByLabel("Тема вопроса").fill("Плотность");
  await card(page, 6).getByRole("button", { name: "Заменить через ИИ" }).click();
  await expect(card(page, 6).getByLabel("Формулировка")).toHaveValue("Почему айсберг плавает?");
  await expect(card(page, 6).getByLabel("Тема вопроса")).toHaveValue("Плотность");
  expect(sent).toMatchObject([{ question_id: "q6", skill_tag: "Плотность" }]);
});

test("broken fields of an old test do not break the page", async ({ page }) => {
  const { panel, button } = await open(page, [[...fine, { id: "q3", type: "short_answer", question: "Самая высокая гора?", correct_answer: "Хан-Тенгри", options: null, items: null, explanation: null, skill_tag: 7 }]]);
  await button.click();
  await expect(panel.getByRole("status")).toHaveText("Вариант A: 2 замечания");
});

test("a long list of pasted questions does not hide the other remarks", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { panel, button } = await open(page, [Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, type: "short_answer", question: `Сколько будет ${i} + 1?`, correct_answer: `${i + 1}`, explanation: "", skill_tag: "" }))]);
  await button.click();
  await expect(panel.locator("li")).toHaveCount(2);
  await expect(panel.locator("li").first().getByRole("button")).toHaveCount(12);
  await expect(panel.locator("li").first()).toContainText("и ещё 38");
  await noSideScroll(page);
});

test("written works and a single question have nothing to check", async ({ page }) => {
  const { button } = await open(page, [[dictation], [fine[0]], fine]);
  await expect(button).toHaveCount(0);
  await page.getByRole("button", { name: "Вариант B", exact: true }).click();
  await expect(button).toHaveCount(0);
  await page.getByRole("button", { name: "Вариант C", exact: true }).click();
  await expect(button).toBeVisible();
});

// The check is offered here only because of the letters, and it must not vanish from under the teacher.
const typedAnswer: Question = { id: "s1", type: "short_answer", question: "Столица Казахстана?", correct_answer: "\u0041стана", explanation: "Пояснение", skill_tag: "география" };
for (const [name, list, corrected] of [
  ["a lone dictation", [{ ...dictation, correct_answer: "М\u0061ма мыла раму." }], "Мама мыла раму."],
  ["a dictation with a typed answer", [{ ...typedAnswer, correct_answer: "к\u0069тап" }, dictation], "к\u0456тап"],
  ["a single typed answer", [typedAnswer], "\u0410стана"],
] as [string, Question[], string][]) {
  test(`wrong letters are found and corrected in ${name}`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 844 });
    const { saves, panel, button } = await open(page, [list]);
    await button.click();
    await expect(panel.locator("li")).toHaveCount(1);
    await panel.getByRole("button", { name: "Исправить буквы" }).click();
    await expect(panel.locator("li")).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator(".page-notice")).toContainText("Буквы исправлены в 1 слове. Сохраните тест");
    await expect(panel.getByRole("status")).toContainText("букв из другого алфавита не найдено.");
    await noSideScroll(page);
    if (shots) await page.screenshot({ path: `${shots}/letters-alone-fixed-${list[0].id}-${list.length}.png` });
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect.poll(() => saves.length).toBe(1);
    expect(saves[0].variants["Variant A"].questions[0].correct_answer).toBe(corrected);
    await expect(button).toBeVisible();
  });
}

test("the check opened on another variant does not vanish after the correction", async ({ page }) => {
  const { panel, button } = await open(page, [fine, [{ ...dictation, correct_answer: "М\u0061ма мыла раму." }], [dictation]]);
  await button.click();
  await page.getByRole("button", { name: "Вариант B", exact: true }).click();
  await panel.getByRole("button", { name: "Исправить буквы" }).click();
  await expect(panel.locator("li")).toHaveCount(0);
  await expect(button).toBeFocused();
  await expect(panel.getByRole("status")).toHaveText("Вариант B: букв из другого алфавита не найдено.");
  await expect(page.locator(".page-notice")).toContainText("Буквы исправлены в 1 слове.");
  // A clean dictation still has nothing to check.
  await page.getByRole("button", { name: "Вариант C", exact: true }).click();
  await expect(button).toHaveCount(0);
});

// Set to a folder to look at the panel.
const shots = process.env.CHECK_SHOTS;

// A Latin "i" in Kazakh words and a Cyrillic "с" in an English one: on the screen they look right.
const mixed: Question[] = [
  choice("m1", "Қай к\u0069тап Абайдың шығармасы?", ["Қара сөздер", "Көшпенділер", "Қан мен тер"]),
  { id: "m2", type: "short_answer", question: "Оқуға арналған басылым қалай аталады?", correct_answer: "к\u0069тап", explanation: "Пояснение", skill_tag: "әдебиет" },
  { ...dictation, id: "m3", correct_answer: "Б\u0069л\u0069м – бұлақ." },
  choice("m4", "Переведите слово «кошка»", ["\u0441at", "dog", "cow"]),
  { id: "m5", type: "short_answer", question: "Чему равна Eкин в покое? $E_{к\u0069н}$", correct_answer: "0", explanation: "Пояснение", skill_tag: "физика" },
];
const mixedB: Question[] = [fine[0], { id: "n2", type: "matching", question: "Сәйкестендір", correct_answer: "", pairs: [{ left: "к\u0069тап", right: "book" }, { left: "мысық", right: "cat" }], explanation: "Пояснение", skill_tag: "сөздік" }];

for (const [locale, width] of [["ru", 360], ["ru", 1280], ["kk", 360], ["en", 360]] as const) {
  test(`letters from another alphabet are named and corrected in one press: ${locale} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { saves, panel } = await open(page, [mixed, mixedB], locale);
    const toggle = panel.getByRole("button").first(), remark = panel.locator("li").filter({ has: page.locator(".test-check-words") });
    await toggle.click();
    await expect(remark).toHaveCount(1);
    await expect(remark.locator(".test-check-jump button")).toHaveText(["1", "2", "3", "4"]);
    if (locale === "ru") {
      await expect(remark).toContainText("В словах есть буквы из другого алфавита");
      await expect(remark).toContainText("Вопрос № 2: такое слово стоит в ответе, который ученик печатает сам.");
      await expect(remark).toContainText("Вопрос № 3: такое слово стоит в тексте диктанта.");
      await expect(remark).toContainText("№ 1: «к\u0069тап»; № 2: «к\u0069тап»; № 3: «Б\u0069л\u0069м»; № 4: «\u0441at»");
      await expect(page.locator(".save-state")).toHaveText("Все изменения сохранены");
    }
    await noSideScroll(page);
    if (shots) await panel.screenshot({ path: `${shots}/letters-found-${locale}-${width}.png` });
    if (shots) { await remark.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/letters-found-page-${locale}-${width}.png` }); }

    const fix = remark.locator(".review-actions button");
    expect((await fix.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await fix.focus();
    await page.keyboard.press("Enter");
    await expect(remark).toHaveCount(0);
    await expect(toggle).toBeFocused();
    const notice = page.locator(".page-notice").getByRole("status");
    await expect(notice).toBeInViewport();
    await expect(notice).toContainText("5");
    await expect(page.locator(".save-state")).toHaveClass(/dirty/);
    expect(saves).toHaveLength(0);
    await noSideScroll(page);
    if (shots) await page.screenshot({ path: `${shots}/letters-fixed-${locale}-${width}.png` });
    if (locale !== "ru") return;

    await expect(notice).toHaveText("Буквы исправлены в 5 словах. Сохраните тест, чтобы изменения остались.");
    await expect(card(page, 4).getByLabel("Правильный ответ")).toHaveValue("cat");
    await page.getByRole("button", { name: "Сохранить", exact: true }).click();
    await expect.poll(() => saves.length).toBe(1);
    const sent = saves[0].variants, [q1, q2, q3, q4, q5] = sent["Variant A"].questions;
    expect(q1.question).toBe("Қай к\u0456тап Абайдың шығармасы?");
    expect(q2.correct_answer).toBe("к\u0456тап");
    expect(q3.correct_answer).toBe("Б\u0456л\u0456м – бұлақ.");
    expect(q4).toEqual({ ...mixed[3], options: ["cat", "dog", "cow"], correct_answer: "cat" });
    expect(q5).toEqual(mixed[4]);
    expect(sent["Variant B"].questions).toEqual([fine[0], { ...mixedB[1], pairs: [{ left: "к\u0456тап", right: "book" }, { left: "мысық", right: "cat" }] }]);
    await expect(page.locator(".save-state")).not.toHaveClass(/dirty/);
  });
}

for (const [locale, width] of [["ru", 360], ["ru", 1280], ["kk", 360], ["en", 1280]] as const) {
  test(`the panel fits the screen: ${locale} ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const { panel } = await open(page, [flawed, fine], locale);
    await panel.getByRole("button").click();
    await expect(panel.locator("li")).toHaveCount(5);
    await noSideScroll(page);
    if (shots) await page.screenshot({ path: `${shots}/check-found-${locale}-${width}.png`, fullPage: true });
    if (shots) await panel.screenshot({ path: `${shots}/check-found-panel-${locale}-${width}.png` });
    await panel.locator("li").nth(1).getByRole("button").last().click();
    if (shots) await page.screenshot({ path: `${shots}/check-jump-${locale}-${width}.png` });
    await page.locator(".wrap > .tabs button").nth(1).click();
    await expect(panel.locator("li")).toHaveCount(0);
    await panel.scrollIntoViewIfNeeded();
    if (shots) await page.screenshot({ path: `${shots}/check-empty-${locale}-${width}.png` });
  });
}
