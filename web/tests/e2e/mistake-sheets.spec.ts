import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { questionVersions } from "../../lib/board-review";
import type { Question } from "../../lib/types";

// The sheets for working on mistakes against mocked Supabase Auth and API routes (as in result-slips.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "Секретное пояснение", correct_answer: "", skill_tag: "Тема" };
const questions: Question[] = [
  { ...base, id: "q1", type: "multiple_choice", question: "Сколько будет $\\frac{1}{2} + \\frac{1}{2}$?", options: ["$\\frac{2}{4}$", "1", "2", "$\\frac{1}{4}$"], correct_answer: "1" },
  { ...base, id: "q2", type: "multiple_select", question: "Какие числа простые?", options: ["2", "3", "4"], correct_answers: ["2", "3"] },
  { ...base, id: "q3", type: "true_false", question: "Ноль — натуральное число.", options: ["Верно", "Неверно"], correct_answer: "Неверно" },
  { ...base, id: "q4", type: "short_answer", question: "Как называется дробь с числителем больше знаменателя?", correct_answer: "неправильная" },
  { ...base, id: "q5", type: "matching", question: "Соотнесите фигуру и число её сторон.", pairs: [{ left: "Треугольник", right: "3 стороны" }, { left: "Квадрат", right: "4 стороны" }, { left: "Пятиугольник", right: "5 сторон" }] },
  { ...base, id: "q6", type: "ordering", question: "Расположите дроби по возрастанию.", items: ["$\\frac{1}{5}$", "$\\frac{1}{4}$", "$\\frac{1}{3}$", "$\\frac{1}{2}$"] },
  { ...base, id: "q7", type: "problem", question: "Поезд прошёл {s} км за {t} ч. Найдите скорость.", variables: [{ name: "s", min: 100, max: 900 }, { name: "t", min: 2, max: 9 }], formula: "s/t", unit: "км/ч" },
  { ...base, id: "q8", type: "dictation", question: "Напишите под диктовку.", correct_answer: "Наступила золотая осень.", dictation_mode: "dictation" },
  { ...base, id: "q9", type: "essay", question: "Опишите, где в жизни нужны дроби.", correct_answer: "Личные заметки учителя" },
];
type Scores = (number | null)[];
const work = (id: string, name: string, scores: Scores, problem = { question: "Поезд прошёл 300 км за 3 ч. Найдите скорость.", answer: "100 км/ч" }) => {
  const waiting = scores.includes(null);
  return {
    id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@example.com`, variant_name: "Variant A", percentage: waiting ? null : 50,
    answers: { q1: "2", q4: "Старый ответ" }, problems: { q7: problem }, submitted_at: "2026-10-24T09:30:00Z", integrity: null,
    result: { requires_manual_review: waiting, per_question: questions.map(({ id: question }, i) => ({ id: question, skill_tag: "Тема", score: scores[i], requires_manual_review: scores[i] === null })) },
  };
};
const works = [
  work("s1", "Данияр", [1, 1, 1, null, 1, 1, 1, 1, 1]),
  work("s2", "Айгерим", [0, 0.5, 0, 0, 0.3, 0.25, 0, 0, 0]),
  work("s3", "Болат", [1, 1, 1, 1, 1, 1, 1, 1, 1]),
  work("s4", "Гүлназ", [0, 1, 1, null, 1, 1, 0, 1, 1], { question: "Поезд прошёл 480 км за 4 ч. Найдите скорость.", answer: "120 км/ч" }),
];

async function openSheets(page: Page, { width = 1280, today = questions, language = "russian", rows = works, versioned = true, fail = false, given = questions } = {}) {
  const state = { fail };
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language, grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "Дроби", instructions: "", questions: today } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => {
    const all = route.request().url().includes("all=true");
    if (all && state.fail) return route.fulfill({ status: 503, json: { error: "Could not load results." } });
    return route.fulfill({ json: { attempts: rows.map(row => all && versioned ? { ...row, versions: questionVersions(given) } : row), summary: { count: rows.length, graded_count: 2, pending_review: 2, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false } });
  });
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await opener(page).click();
  return state;
}
const TITLE = "Листы для работы над ошибками";
const opener = (page: Page) => page.getByRole("button", { name: TITLE });
const view = (page: Page) => page.getByRole("dialog", { name: TITLE });
const sheets = (page: Page) => view(page).getByRole("article");
const tasks = (page: Page, sheet: number) => sheets(page).nth(sheet).locator(".print-questions > li");
/** The text of each page without spaces: a letter from another font is split off its word. */
async function pdfPages(page: Page) {
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ format: "A4", preferCSSPageSize: true })), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) =>
    (await (await pdf.getPage(i + 1)).getTextContent()).items.map(item => "str" in item ? item.str : "").join("").replace(/\s+/g, "")));
}

test("a sheet for each student with a mistake, holding only the questions they missed", async ({ page }) => {
  await openSheets(page);
  await expect(sheets(page).getByRole("heading", { level: 2 })).toHaveText(["Айгерим", "Гүлназ"]);
  await expect(sheets(page).nth(0)).toContainText("Работа над ошибками");
  await expect(sheets(page).nth(0)).toContainText("Дроби · 24.10.2026");
  await expect(sheets(page).nth(0)).toContainText("Дата:");
  await expect(tasks(page, 0)).toHaveCount(9);
  // The fourth answer of Гүлназ still awaits the teacher.
  expect(await tasks(page, 1).evaluateAll(list => list.map(item => (item as HTMLLIElement).value))).toEqual([1, 7]);
  await expect(tasks(page, 0).nth(6)).toContainText("300 км за 3 ч");
  await expect(tasks(page, 1).nth(1)).toContainText("480 км за 4 ч");
  for (const item of await tasks(page, 0).all()) expect(await item.locator(".print-lines i").count()).toBeGreaterThan(1);
  await expect(tasks(page, 0).nth(0).locator(".katex").first()).toBeVisible();

  await expect(view(page)).toContainText("Листов для учеников: 2");
  await expect(view(page)).toContainText("Лист не нужен, за все ответы полный балл: Болат.");
  await expect(view(page)).toContainText("в листы не вошли: Гүлназ, Данияр.");
  await expect(view(page)).not.toContainText("@example.com");
});

test("nothing on the sheets gives the answers away", async ({ page }) => {
  await openSheets(page);
  await expect(sheets(page)).toHaveCount(2);
  for (const secret of ["Секретное пояснение", "Старый ответ", "неправильная", "100 км/ч", "золотая осень", "Личные заметки", "Ответы"]) await expect(view(page)).not.toContainText(secret);
  const rights = await tasks(page, 0).nth(4).locator(".print-match ul li").allInnerTexts();
  expect(rights).toHaveLength(3);
  expect(rights.map(text => text.replace(/^.\)\s*/, ""))).not.toEqual(["3 стороны", "4 стороны", "5 сторон"]);
  const order = async () => (await tasks(page, 0).nth(5).locator(".print-order annotation").allTextContents());
  const first = await order();
  expect([...first].sort()).toEqual([2, 3, 4, 5].map(n => `\\frac{1}{${n}}`));
  expect(first).not.toEqual([5, 4, 3, 2].map(n => `\\frac{1}{${n}}`));
  await page.keyboard.press("Escape");
  await opener(page).click();
  await expect(sheets(page)).toHaveCount(2);
  expect(await order()).toEqual(first);
});

test("each student starts on a new page, and the key is a page of its own", async ({ page }) => {
  await openSheets(page);
  const key = view(page).getByText("Ответы: Дроби");
  await expect(sheets(page)).toHaveCount(2);
  await expect(key).toHaveCount(0);
  const without = await pdfPages(page);
  expect(without.join(" ")).not.toContain("Ответы");
  await view(page).getByLabel("Добавить ответы для учителя на отдельной странице").check();
  await expect(key).toBeVisible();
  const pages = await pdfPages(page);
  expect(pages).toHaveLength(without.length + 1);
  expect(pages[0]).toContain("Айгерим");
  const second = pages.findIndex(text => text.includes("Гүлназ") && text.includes("480км"));
  expect(second).toBeGreaterThan(0);
  expect(pages[second]).not.toMatch(/Айгерим|Ответы/);
  expect(pages.slice(0, second).join(" ")).not.toContain("Гүлназ");
  expect(pages.at(-1)).toContain("Ответы:Дроби");
  expect(pages.at(-1)).toContain("Айгерим:100км/ч");
  expect(pages.at(-1)).toContain("Гүлназ:120км/ч");
  expect(pages.slice(0, -1).join(" ")).not.toContain("100км/ч");
  // The controls of the screen stay off the paper.
  expect(pages.join(" ")).not.toMatch(/Закрыть|Печатайте|Листненужен/);
  await view(page).getByRole("button", { name: "Печать / PDF" }).click();
  await expect(page).toHaveTitle("printed");
});

test("edited and removed questions are left out, and the teacher is told", async ({ page }) => {
  await openSheets(page, { today: [{ ...questions[0], question: "Новый текст" }, ...questions.slice(1, 8)], rows: [...works, work("s5", "Ерлан", [0, 1, 1, 1, 1, 1, 1, 1, 1])] });
  await expect(sheets(page).getByRole("heading", { level: 2 })).toHaveText(["Айгерим", "Гүлназ"]);
  await expect(tasks(page, 0)).toHaveCount(7);
  await expect(view(page)).not.toContainText("Новый текст");
  await expect(view(page)).toContainText("изменились или могли измениться после выдачи теста: Вопрос 1, Вопрос удалён из теста после выдачи. Из-за этого остались без листа: Ерлан.");
});

test("the teacher is told where the text of a dictation is, but not for copying, which has it on the sheet", async ({ page }) => {
  const note = view(page).getByText("В листах есть диктант. Текст, который нужно читать вслух, печатается только в ответах для учителя.");
  await openSheets(page);
  await expect(note).toBeVisible();
  // Without the work that has a mistake in the dictation.
  await page.unrouteAll();
  await openSheets(page, { rows: works.filter(({ id }) => id !== "s2") });
  await expect(sheets(page)).toHaveCount(1);
  await expect(note).toHaveCount(0);
  await page.unrouteAll();
  const copying = questions.map((question): Question => question.type === "dictation" ? { ...question, dictation_mode: "copy" } : question);
  await openSheets(page, { today: copying, given: copying });
  await expect(tasks(page, 0).nth(7)).toContainText("Наступила золотая осень.");
  await expect(note).toHaveCount(0);
});

test("with nothing to print the reason is given and the print button is off", async ({ page }) => {
  await openSheets(page, { versioned: false });
  await expect(view(page)).toContainText("Печатать нечего");
  await expect(view(page)).toContainText("Из-за этого остались без листа: Айгерим, Гүлназ.");
  await expect(view(page).getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
  await expect(view(page).getByRole("checkbox")).toHaveCount(0);
  await expect(sheets(page)).toHaveCount(0);
});

test("on a phone the sheets fit and Escape returns to the button", async ({ page }) => {
  await openSheets(page, { width: 360 });
  await expect(sheets(page)).toHaveCount(2);
  await view(page).getByRole("checkbox").check();
  expect(await view(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
});

test("a failed download can be tried again", async ({ page }) => {
  const state = await openSheets(page, { fail: true });
  await expect(view(page).getByRole("alert")).toBeVisible();
  await expect(view(page).getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
  state.fail = false;
  await view(page).getByRole("button", { name: "Обновить" }).click();
  await expect(sheets(page)).toHaveCount(2);
});

test("the sheets speak the language of the test", async ({ page }) => {
  await openSheets(page, { language: "kazakh" });
  await expect(sheets(page).nth(0)).toContainText("Қатемен жұмыс");
  await expect(sheets(page).nth(0)).toHaveAttribute("lang", "kk");
});
