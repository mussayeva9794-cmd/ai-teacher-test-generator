import { expect, test, type Page } from "@playwright/test";

// The answer sheet option on the print page against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ serviceWorkers: "block" });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "", correct_answer: "" };
const essay = { ...base, id: "essay", type: "essay", question: "Моя школа", criteria: [{ name: "Содержание", points: 4 }] };
const mixed = (letter: string) => ({ title: "", instructions: "", questions: [
  { ...base, id: `${letter}1`, type: "multiple_choice", question: "2 + 2", options: ["3", "4", "5"], correct_answer: letter === "A" ? "4" : "5" },
  { ...base, id: `${letter}2`, type: "multiple_select", question: "Чётные числа", options: ["2", "3", "4", "5"], correct_answers: ["2", "4"] },
  { ...base, id: `${letter}3`, type: "true_false", question: "Земля вращается", options: ["Верно", "Неверно"], correct_answer: "Верно" },
  { ...base, id: `${letter}4`, type: "matching", question: "Столицы", pairs: [{ left: "Франция", right: "Париж" }, { left: "Казахстан", right: "Астана" }] },
  { ...base, id: `${letter}5`, type: "ordering", question: "По возрастанию", items: ["один", "два", "три"] },
  { ...base, id: `${letter}6`, type: "problem", question: "v = {v} м/с, t = 2 с. Путь?", variables: [{ name: "v", min: 2, max: 90 }], formula: "v*2", unit: "м" },
  { ...base, id: `${letter}7`, type: "short_answer", question: "Почему?", correct_answer: "Тайный ответ" },
  { ...essay, id: `${letter}8` },
] });
const OPTION = "Добавить бланки ответов для учеников";

async function openPrint(page: Page, variants: Record<string, unknown>, language = "russian") {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", owner_id: teacher.id, title: "Проверка", topic: "", language, grade_level: "5", status: "draft", created_at: "2026-10-20T10:00:00Z", variants } } }));
  await page.goto("/tests/t1/print");
  await expect(page.locator(".print-sheet").first()).toBeVisible();
}

test("the answer sheet is off by default and adds a page for each variant and its key", async ({ page }) => {
  await openPrint(page, { "Variant A": mixed("A"), "Variant B": mixed("B") });
  await page.getByLabel("Вариант B").check();
  const pages = page.locator(".print-sheet");
  await expect(page.getByLabel(OPTION)).not.toBeChecked();
  const note = page.getByText("Печатайте на одной стороне листа");
  await expect(note).toHaveCount(0);
  await expect(pages.first().getByText("Запишите рядом с цифрой подходящую букву.")).toBeVisible();
  await expect(pages).toHaveCount(3);
  await expect(page.locator(".print-sheet").first().locator(".print-lines i")).toHaveCount(3 + 2 + 18);
  const before = await page.locator(".print-key").innerText();

  await page.getByLabel(OPTION).check();
  await expect(page.locator(".print-sheet .eyebrow")).toHaveText(["Вариант A", "Бланк ответов — Вариант A", "Вариант B", "Бланк ответов — Вариант B", "Ключ к бланку — Вариант A", "Ключ к бланку — Вариант B"]);
  expect(await page.locator(".print-key").innerText()).toBe(before);

  // The questions can be used again: nothing to fill in, and the ordering lines have letters.
  const questions = pages.first();
  await expect(questions.locator(".print-fields, .print-lines i, .print-order i, .print-match i")).toHaveCount(0);
  await expect(questions.getByText("Ответы пишите на бланке.")).toBeVisible();
  await expect(questions.locator(".print-order li").first()).toHaveText(/^А\) /);
  await expect(questions.getByText("На бланке рядом с каждой цифрой напишите подходящую букву.")).toBeVisible();
  await expect(questions.getByText("Запишите рядом с цифрой подходящую букву.")).toHaveCount(0);

  const blank = page.locator(".answer-sheet:not(.answer-key)").first();
  await expect(blank.locator(".print-fields span")).toHaveText(["Фамилия, имя: ", "Класс: ", "Дата: "]);
  const labels = (n: number) => blank.locator("li").nth(n).locator("span").allInnerTexts().then(texts => texts.map(text => text.trim()));
  expect(await labels(0)).toEqual(["А", "Б", "В"]);
  expect(await labels(1)).toEqual(["А", "Б", "В", "Г"]);
  expect(await labels(2)).toEqual(["Верно", "Неверно"]);
  expect(await labels(3)).toEqual(["1", "2"]);
  expect(await labels(4)).toEqual(["А", "Б", "В"]);
  expect(await labels(5)).toEqual(["м"]);
  await expect(blank.locator("li").nth(7)).toContainText("Ответ — на отдельном листе");

  // The advice on printing is for the screen only.
  await expect(note).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(note).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  // Nothing of the key is on a student's page.
  await expect(blank.locator("svg, em")).toHaveCount(0);
  for (const cell of await blank.locator("li i").allInnerTexts()) expect(cell).toBe("");
  await expect(blank).not.toContainText("Тайный ответ");
});

test("the key marks the same answers as the list, in the same places as the blank sheet", async ({ page }) => {
  await openPrint(page, { "Variant A": mixed("A"), "Variant B": mixed("B") });
  await page.getByLabel("Вариант B").check();
  await page.getByLabel(OPTION).check();
  await page.emulateMedia({ media: "print" });
  for (const n of [0, 1]) {
    const key = page.locator(".answer-key").nth(n);
    const list = await page.locator(".print-key-block").nth(n).locator("ol > li").allInnerTexts();
    const marked = (row: number) => key.locator("li").nth(row).locator("span").filter({ has: page.locator("svg") }).allInnerTexts().then(texts => texts.map(text => text.trim()));
    const cells = (row: number) => key.locator("li").nth(row).locator("i").allInnerTexts();
    expect(await marked(0)).toEqual([n ? "В" : "Б"]);
    for (const row of [0, 1]) expect(await marked(row)).toEqual(list[row].split("; ").map(text => text[0]));
    expect(await marked(2)).toEqual(["Верно"]);
    expect((await cells(3)).map((letter, i) => `${i + 1} — ${letter}`).join(", ")).toBe(list[3]);
    expect((await cells(4)).join(", ")).toBe(list[4]);
    for (const row of [5, 6]) await expect(key.locator("li").nth(row).locator("em")).toHaveText(list[row]);

    // Laid side by side the rows meet: same position and size on both pages.
    const places = (sheet: typeof key) => sheet.evaluate(element => { const top = element.getBoundingClientRect().top; return [...element.querySelectorAll("li, li i")].map(item => { const box = item.getBoundingClientRect(); return [box.x, box.y - top, box.width, box.height].map(Math.round); }); });
    expect(await places(key)).toEqual(await places(page.locator(".answer-sheet:not(.answer-key)").nth(n)));
  }
  await expect(page.locator(".answer-key svg").first()).toBeVisible();
  await expect(page.getByLabel(OPTION)).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.getByLabel("Добавить лист ответов для учителя").uncheck();
  await expect(page.locator(".answer-key, .print-key")).toHaveCount(0);
  await expect(page.locator(".answer-sheet")).toHaveCount(2);
});

test("eight options stay on one row, each letter next to its own box, and a long word is not cut", async ({ page }) => {
  const options = ["1", "2", "3", "4", "5", "6", "7", "8"];
  await openPrint(page, { "Variant A": { title: "", instructions: "", questions: [
    { ...base, id: "q1", type: "multiple_choice", question: "Восемь", options, correct_answer: "8" },
    { ...base, id: "q2", type: "multiple_choice", question: "Два", options: ["1", "2"], correct_answer: "2" },
    { ...base, id: "q3", type: "short_answer", question: "Слово", correct_answer: "a".repeat(70) },
  ] } });
  await page.getByLabel(OPTION).check();
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 688, height: 1016 });
  const boxes = await page.locator(".answer-sheet").first().locator("li").first().locator("span").evaluateAll(spans => spans.map(span => {
    const text = document.createRange(); text.selectNodeContents(span.firstChild!);
    const letter = text.getBoundingClientRect(); const box = span.querySelector("i")!.getBoundingClientRect();
    return { top: box.top, left: letter.left, gap: box.left - letter.right, right: box.right };
  }));
  expect(new Set(boxes.map(box => Math.round(box.top))).size).toBe(1);
  boxes.slice(1).forEach((box, i) => expect(box.left - boxes[i].right).toBeGreaterThan(box.gap * 2));
  const answer = page.locator(".answer-key em");
  expect(await answer.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("the sheet is in the language of the test and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openPrint(page, { "Variant A": mixed("A") }, "kazakh");
  await page.getByLabel(OPTION).check();
  const blank = page.locator(".answer-sheet").first();
  await expect(blank.getByText("Жауап бланкісі — A нұсқасы")).toBeVisible();
  await expect(blank.locator("li").first().locator("span")).toHaveText([/^A/, /^B/, /^C/]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("50 questions fit on one page, and a written work has no such option", async ({ page }) => {
  const questions = Array.from({ length: 50 }, (_, i) => ({ ...base, id: `q${i}`, type: "multiple_choice", question: `Вопрос ${i + 1}`, options: ["1", "2", "3", "4", "5"], correct_answer: "3" }));
  await openPrint(page, { "Variant A": { title: "", instructions: "", questions }, "Variant B": { title: "", instructions: "", questions: [essay] } });
  await page.getByLabel(OPTION).check();
  await page.emulateMedia({ media: "print" });
  // A4 without the 14 mm margins, at 96 dpi.
  await page.setViewportSize({ width: 688, height: 1016 });
  expect((await page.locator(".answer-sheet").first().boundingBox())!.height).toBeLessThan(1016);
  // Two-digit numbers have room to the left of the question.
  expect(await page.locator(".print-questions").first().evaluate(list => parseFloat(getComputedStyle(list).paddingLeft))).toBeGreaterThan(24);
  await page.emulateMedia({ media: "screen" });
  await page.getByLabel("Вариант B").check();
  await expect(page.locator(".answer-sheet:not(.answer-key)")).toHaveCount(1);
  await page.getByLabel("Вариант A").uncheck();
  await expect(page.getByLabel(OPTION)).toHaveCount(0);
  await expect(page.locator(".answer-sheet")).toHaveCount(0);
  await expect(page.locator(".print-lines i")).toHaveCount(18);
});
