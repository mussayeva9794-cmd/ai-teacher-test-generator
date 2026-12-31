import { expect, test, type Page } from "@playwright/test";
import type { TestVariant } from "../../lib/types";

// Four variants from one, without AI, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "77777777-7777-4777-8777-777777777777";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const choice = (id: string, question: string, options: string[]) => ({ id, type: "multiple_choice", question, options, correct_answer: options[0], explanation: "", skill_tag: "" });
const questions = [
  choice("q1", "Столица Казахстана?", ["Астана", "Алматы", "Шымкент", "Актау"]),
  choice("q2", "Самая длинная река?", ["Иртыш", "Урал", "Чу", "Или"]),
  choice("q3", "Самое глубокое озеро?", ["Байкал", "Балхаш", "Зайсан", "Алаколь"]),
  { id: "q4", type: "short_answer", question: "Самая высокая гора страны?", correct_answer: "Хан-Тенгри", explanation: "", skill_tag: "" },
];
const dictation = { id: "d", type: "dictation", dictation_mode: "dictation", question: "Напишите текст.", correct_answer: "Кот спит.", explanation: "", skill_tag: "" };
const only = (list: object[]) => ({ "Variant A": { title: "География", instructions: "", questions: list } });
type Saved = { status?: string; variants: Record<string, TestVariant> };

/** `answers`: the statuses of the saves, in order. */
async function open(page: Page, { variants = only(questions) as object, status = "draft", answers = [200] } = {}) {
  const saves: Saved[] = [], shared: { variant_name: string }[] = [];
  const stored = { id: TEST_ID, owner_id: teacher.id, title: "География", topic: "", language: "russian", grade_level: "", status, created_at: "2026-10-20T10:00:00Z", variants };
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => {
    if (route.request().method() !== "PATCH") return route.fulfill({ json: { test: stored } });
    const body = route.request().postDataJSON() as Saved;
    const code = answers[Math.min(saves.push(body), answers.length) - 1];
    if (code !== 200) return route.fulfill({ status: code, json: { error: "Test could not be updated." } });
    Object.assign(stored, body);
    return route.fulfill({ json: { test: { id: TEST_ID, status: stored.status } } });
  });
  await page.route(`**/api/tests/${TEST_ID}/share`, route => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { links: [] } });
    shared.push(route.request().postDataJSON());
    return route.fulfill({ json: { token: "tok", url: "http://127.0.0.1:4173/s/tok" } });
  });
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  await expect(page.locator(".question-editor").first()).toBeVisible();
  return { saves, shared };
}
const make = (page: Page) => page.getByRole("button", { name: "Сделать 4 варианта" });
const tab = (page: Page, letter: string) => page.getByRole("button", { name: `Вариант ${letter}`, exact: true });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const wordings = (page: Page) => page.getByLabel("Формулировка").evaluateAll(fields => fields.map(field => (field as HTMLTextAreaElement).value));

test("one variant becomes four, a failed save keeps them, and they print and share", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { saves, shared } = await open(page, { answers: [503, 200] });
  await expect(page.getByText("вопросы останутся теми же, изменится порядок вопросов и ответов")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // An edit that is not saved yet goes into every variant.
  await page.getByLabel("Формулировка").first().fill("Главный город Казахстана?");

  const asked: string[] = [];
  page.once("dialog", dialog => { asked.push(dialog.message()); void dialog.dismiss(); });
  await make(page).click();
  expect(asked[0]).toContain("После сохранения в тесте станет 4 варианта, и вернуться к одному варианту будет нельзя.");
  await expect(tab(page, "B")).toHaveCount(0);

  page.on("dialog", dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await make(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByText("Добавлены варианты B, C и D.")).toBeVisible();
  await expect(make(page)).toHaveCount(0);
  await expect(tab(page, "B")).toBeFocused();
  // Below the sticky bar, not under it.
  await expect.poll(async () => (await tab(page, "B").boundingBox())!.y - await page.locator(".save-bar").evaluate(bar => bar.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  const first = await wordings(page);
  expect(first[0]).toBe("Главный город Казахстана?");
  const orders = [first];
  for (const letter of ["B", "C", "D"]) {
    await tab(page, letter).click();
    orders.push(await wordings(page));
    expect([...orders.at(-1)!].sort()).toEqual([...first].sort());
    await expect(page.locator(".question-editor.has-problem")).toHaveCount(0);
  }
  expect(saves).toHaveLength(0);
  // The server does not know variant D yet, so AI is not asked and no dialog opens.
  const before = asked.length;
  await page.getByRole("button", { name: "Заменить через ИИ" }).first().click();
  await expect(page.getByText("Этот вариант ещё не сохранён. Сначала сохраните тест.")).toBeVisible();
  expect(asked).toHaveLength(before);

  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator(".page-notice .error")).toBeVisible();
  await expect(page.getByText("Есть несохранённые изменения")).toBeVisible();
  await expect(tab(page, "D")).toBeVisible();
  await page.getByRole("button", { name: "Опубликовать" }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  expect(saves[1].status).toBe("published");
  expect(Object.keys(saves[1].variants)).toEqual(["Variant A", "Variant B", "Variant C", "Variant D"]);
  expect(new Set(Object.values(saves[1].variants).map(({ questions: list }) => JSON.stringify(list.map(q => [q.question, q.options])))).size).toBe(4);
  for (const { questions: list } of Object.values(saves[1].variants)) expect(list.find(q => q.question.startsWith("Главный"))!.correct_answer).toBe("Астана");

  await page.getByRole("button", { name: "Поделиться" }).click();
  await tab(page, "C").click();
  await page.getByRole("button", { name: "Создать и скопировать ссылку" }).click();
  await expect.poll(() => shared.map(link => link.variant_name)).toEqual(["Variant C"]);

  await page.goto(`/tests/${TEST_ID}/print`);
  for (const letter of ["B", "C", "D"]) await page.getByLabel(`Вариант ${letter}`).check();
  await page.getByLabel(/бланк/i).check();
  await expect(page.locator(".answer-key")).toHaveCount(4);
  await expect(page.locator(".print-key-block")).toHaveCount(4);
  for (const letter of ["A", "B", "C", "D"]) {
    const { questions: list } = saves[1].variants[`Variant ${letter}`];
    const key = await page.locator(".print-key-block").nth("ABCD".indexOf(letter)).locator("li").allTextContents();
    expect(key.map(line => line.replace(/^.\) /, ""))).toEqual(list.map(q => q.correct_answer));
  }
});

test("a broken question is fixed first", async ({ page }) => {
  await open(page, { status: "published" });
  let asked = 0;
  page.on("dialog", dialog => { asked += 1; void dialog.accept(); });
  await page.getByLabel("Формулировка").first().fill("");
  await make(page).click();
  await expect(page.getByText("Исправьте отмеченные вопросы в варианте «Вариант A», затем сохраните.")).toBeVisible();
  await expect(tab(page, "B")).toHaveCount(0);
  expect(asked).toBe(0);
  await page.getByLabel("Формулировка").first().fill("Столица?");
  await make(page).click();
  await expect(tab(page, "D")).toBeVisible();
  await expect(page.locator(".page-notice .error")).toHaveCount(0);
});

for (const [name, variants] of [
  ["a test with four variants", Object.fromEntries(["A", "B", "C", "D"].map(letter => [`Variant ${letter}`, only(questions)["Variant A"]]))],
  ["a dictation", only([dictation])], ["a test with a dictation in it", only([...questions, dictation])], ["a single question", only(questions.slice(0, 1))],
] as const) test(`${name} has no such button`, async ({ page }) => {
  await open(page, { variants });
  await expect(page.getByLabel("Название теста")).toBeVisible();
  await expect(make(page)).toHaveCount(0);
});
