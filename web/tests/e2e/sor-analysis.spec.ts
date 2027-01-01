import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// The written analysis of a СОР/СОЧ, against mocked Supabase Auth and API routes (as in item-analysis.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "66666666-6666-4666-8666-666666666666";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const points = [2, 3, 5];
const questions = ["Сложите дроби", "Сравните дроби", "Решите задачу"].map((question, i) => ({ id: `q${i + 1}`, type: "short_answer", question, correct_answer: "да", explanation: "", skill_tag: "Дроби" }));
const rows = ["Складывает дроби с разными знаменателями", "Сравнивает обыкновенные дроби", "Решает текстовые задачи на части целого"].map((criterion, i) => ({ task: i + 1, criterion, descriptor: "", points: points[i] }));
const variants = { "Variant A": { title: "Дроби", instructions: "", questions, assessment: { kind: "sor", rows } } };
/** null: the answer waits for the teacher. */
const work = (id: string, name: string, scores: (number | null)[], extra = {}) => {
  const pending = scores.includes(null);
  return {
    id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", submitted_at: "2026-10-26T20:00:00Z", integrity: null, answers: {},
    percentage: pending ? null : scores.reduce<number>((sum, score, i) => sum + score! * points[i], 0) * 10,
    result: { requires_manual_review: pending, per_question: scores.map((score, i) => ({ id: `q${i + 1}`, skill_tag: "", score: score ?? 0, requires_manual_review: score === null, points: points[i] })) }, ...extra,
  };
};
const works = [
  work("a1", "Болат Ермек", [1, 1, 1]), work("a2", "Ким Анна", [1, 1, 0.2]), work("a3", "Ким Анна", [1, 0, 0]), work("a4", "Әбенова Іңкәр", [1, 1, null]),
  work("b1", "Серік Дана", [0, 1, 1], { link_id: "l2" }),
];
const member = (id: string) => ({ id, email: `${id}@school.kz`, student_id: id, created_at: "2026-09-01T09:00:00Z" });
const classes = [["l1", "7А", ["a1", "a2", "a3", "a4", "a5"]], ["l2", "7Ә", ["b1"]]].map(([id, name, members]) => ({ id: `class ${id}`, name, is_active: true, created_at: "2026-09-01T09:00:00Z", web_class_members: (members as string[]).map(member) }));

async function openResults(page: Page, { width = 1280, locale = "ru", attempts = works as object[] } = {}) {
  const state = { fail: false };
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => { if ((window as { blocked?: boolean }).blocked) throw new Error("blocked"); (window as { copied?: string }).copied = text; } } });
  }, [`sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  const link = (id: string) => ({ id, class_id: `class ${id}`, token: id, url: "http://localhost/t/x", variant_name: "Variant A", is_active: true, settings: { allowed_students: [], deadline_at: null, timer_minutes: 0 }, created_at: "2026-10-20T10:00:00Z" });
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: [link("l1"), link("l2")] } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { owner_id: teacher.id, topic: "Обыкновенные дроби", language: "russian", grade_level: "7", created_at: "2026-10-20T10:00:00Z", id: TEST_ID, title: "СОР 1", status: "published", variants } } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => state.fail && route.request().url().includes("all=true") ? route.fulfill({ status: 503, json: { error: "x" } })
    : route.fulfill({ json: { attempts, summary: { count: attempts.length, graded_count: attempts.length && 4, pending_review: 1, average: 70 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  return state;
}
const opener = (page: Page, name = "Анализ СОР/СОЧ") => page.getByRole("button", { name });
const view = (page: Page, name = "Анализ СОР/СОЧ") => page.getByRole("dialog", { name });
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: name.startsWith("entry") }); };

test("the report of a class: figures, levels, criteria and the teacher's own words, copied as text", async ({ page }) => {
  await openResults(page);
  await opener(page).click();
  const sheet = view(page).getByRole("article");
  await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Анализ СОР");
  for (const line of ["Класс: 7А", "Название теста: СОР 1", "Тема теста: Обыкновенные дроби", "Дата сдачи: 27.10.2026", "Выполнили работу: 4 из 5", "Максимальный балл: 10", "Качество знаний: 33% (доля оценок 4–5: 1 из 3)", "Успеваемость: 67% (доля оценок 3–5: 2 из 3)"]) await expect(sheet).toContainText(line);
  await expect(sheet).toContainText("Результаты предварительные. Ещё 1 работа ждёт проверки учителя и не учтена в оценках.");
  await expect(sheet.getByRole("row")).toHaveText(["Высокий (85–100%)1 ученикБолат Ермек", "Средний (40–84%)1 ученикКим Анна (a2@school.kz)", "Низкий (0–39%)1 ученикКим Анна (a3@school.kz)"]);
  await expect(sheet.locator("section").filter({ hasText: "Хорошо усвоено" }).getByRole("listitem")).toHaveText(["Складывает дроби с разными знаменателями — 100%", "Сравнивает обыкновенные дроби — 67%"]);
  await expect(sheet.locator("section").filter({ hasText: "Вызвало затруднения" }).getByRole("listitem")).toHaveText(["Решает текстовые задачи на части целого — 40%"]);

  const field = (name: string) => view(page).getByRole("textbox", { name, exact: true });
  await expect(field("Затруднения учеников")).toHaveValue("");
  await expect(sheet.getByText("Решает текстовые задачи на части целого — 40%")).toHaveCount(1);
  await expect(view(page).getByText("Текст не сохраняется после закрытия страницы")).toBeVisible();
  await expect(field("Причины затруднений")).toHaveValue("");
  await field("Предмет").fill("Математика");
  await field("Планируемая работа").fill("Повторить задачи\nс Ким Анной");
  await shot(page, "desktop");
  await view(page).getByRole("button", { name: "Скопировать" }).click();
  await expect(view(page).getByText("Сводка скопирована.")).toBeVisible();
  await sheet.evaluate(element => element.scrollIntoView());
  await shot(page, "desktop-sheet");
  const copied = await page.evaluate(() => (window as { copied?: string }).copied!);
  expect(copied).toMatch(/^Анализ СОР\nКласс: 7А\nПредмет: Математика\n/);
  expect(copied).toContain("Причины затруднений\n____________________\n\nПланируемая работа\nПовторить задачи\nс Ким Анной");

  // Another class has its own figures and texts; closing the report loses nothing.
  await view(page).getByLabel("Класс или ссылка").selectOption({ label: "7Ә" });
  await expect(view(page).getByText("Сводка скопирована.")).toHaveCount(0);
  await expect(sheet).toContainText("Выполнили работу: 1 из 1");
  await expect(sheet).not.toContainText("предварительные");
  await expect(field("Планируемая работа")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(opener(page)).toBeFocused();
  // The class chosen last is still chosen, also after another tab of the page.
  await page.keyboard.press("Enter");
  await expect(view(page).getByLabel("Класс или ссылка").locator("option:checked")).toHaveText("7Ә");
  await view(page).getByLabel("Класс или ссылка").selectOption({ label: "7А" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Вопросы", exact: true }).click();
  await expect(opener(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Результаты", exact: true }).click();
  await opener(page).click();
  await expect(field("Предмет")).toHaveValue("Математика");
  await expect(field("Планируемая работа")).toHaveValue("Повторить задачи\nс Ким Анной");
  await view(page).getByLabel("Класс или ссылка").selectOption({ label: "Все" });
  await expect(sheet).toContainText("Класс: 7А, 7Ә");
  await expect(sheet).toContainText("Выполнили работу: 5 из 6");
});

test("on paper only the report is left, with lines for what is not filled in", async ({ page }) => {
  await openResults(page);
  await opener(page).click();
  await view(page).getByRole("button", { name: "Печать" }).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("h1")).toBeHidden();
  await expect(view(page).getByLabel("Предмет")).toBeHidden();
  await expect(view(page).getByRole("button")).toHaveCount(0);
  const sheet = view(page).getByRole("article");
  await expect(view(page).getByText("Текст не сохраняется")).toBeHidden();
  await expect(sheet.locator(".print-lines")).toHaveCount(3);
  await expect(sheet.locator("p > i")).toHaveCount(2); // the subject and the signature
  await page.setViewportSize({ width: 688, height: 1017 }); // A4 without the 14 mm margins
  await shot(page, "print");
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, format: "A4", path: process.env.SHOTS && `${process.env.SHOTS}/print.pdf` })), verbosity: 0 }).promise;
  expect(pdf.numPages).toBe(1);
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => "str" in item ? item.str : "").join(" ");
  expect(text).toContain("Учитель");
  expect(text).not.toContain("Скопировать");
});

test("when nothing is checked yet there is nothing to print, and a failed load can be tried again", async ({ page }) => {
  const state = await openResults(page, { attempts: [works[3]] });
  state.fail = true;
  await opener(page).click();
  await expect(view(page).getByRole("alert")).toContainText("Не удалось загрузить результаты.");
  state.fail = false;
  await view(page).getByRole("button", { name: "Обновить" }).click();
  await expect(view(page)).toContainText("Ещё 1 работа ждёт проверки учителя");
  await expect(view(page).getByRole("button", { name: "Печать" })).toBeDisabled();
  await expect(view(page).getByRole("article")).toHaveCount(0);
});

test("a browser that does not copy shows the text to copy by hand", async ({ page }) => {
  await openResults(page);
  await opener(page).click();
  await page.evaluate(() => { (window as { blocked?: boolean }).blocked = true; });
  await view(page).getByRole("button", { name: "Скопировать" }).click();
  await expect(view(page).getByRole("alert")).toBeVisible();
  await expect(view(page).getByRole("textbox", { name: "Анализ СОР/СОЧ" })).toHaveValue(/^Анализ СОР\nКласс: 7А/);
});

test("without submitted works the report is not offered", async ({ page }) => {
  await openResults(page, { attempts: [] });
  await expect(page.getByText("Ученики ещё не отправили ответы.")).toBeVisible();
  await expect(opener(page)).toHaveCount(0);
});

test("on a phone the report fits, in every language", async ({ page }) => {
  for (const [locale, name, heading] of [["ru", "Анализ СОР/СОЧ", "Анализ СОР"], ["kk", "БЖБ/ТЖБ талдауы", "БЖБ талдауы"], ["en", "SOR/SOCh analysis", "SOR analysis"]]) {
    await page.unrouteAll();
    await openResults(page, { width: 360, locale });
    await expect(opener(page, name)).toBeVisible();
    await shot(page, `entry-${locale}`);
    await opener(page, name).click();
    const sheet = view(page, name).getByRole("article");
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText(heading);
    expect(await view(page, name).evaluate(element => element.scrollWidth)).toBeLessThanOrEqual(360);
    for (const control of await view(page, name).locator("button, input, select, textarea").all()) {
      const box = (await control.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    // No level range is broken between its two numbers or runs out of its cell.
    expect(await sheet.locator("th").evaluateAll(cells => cells.every(cell => cell.scrollWidth <= cell.clientWidth && cell.querySelector("span")!.getClientRects().length === 1))).toBe(true);
    await shot(page, `phone-${locale}-top`);
    await view(page, name).evaluate(element => element.scrollTo(0, element.scrollHeight / 2));
    await shot(page, `phone-${locale}-sheet`);
  }
});
