import { readFile } from "node:fs/promises";
import { expect, test, type Page, type Route } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// The item-by-item table taken out of the class analytics, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "55555555-5555-4555-8555-555555555555";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const asked = (count: number, text = (i: number) => `Вопрос о дробях номер ${i + 1}`) => ({ title: "Дроби", instructions: "", questions: Array.from({ length: count }, (_, i) => ({ id: `q${i + 1}`, type: "short_answer", question: text(i), correct_answer: "да", explanation: "", skill_tag: i % 2 ? "Проценты" : "Обыкновенные дроби" })) });
/** null: the answer waits for the teacher. */
const work = (id: string, name: string, scores: (number | null)[], points: number[], extra = {}) => {
  const total = points.reduce((a, b) => a + b, 0), pending = scores.includes(null);
  return {
    id, link_id: "l1", student_id: id, student_name: name, student_email: `${id}@school.kz`, variant_name: "Variant A", submitted_at: "2026-10-26T20:00:00Z", integrity: null, answers: {},
    percentage: pending ? null : Math.round(scores.reduce<number>((sum, score, i) => sum + score! * points[i], 0) / total * 10000) / 100,
    result: { requires_manual_review: pending, per_question: scores.map((score, i) => ({ id: `q${i + 1}`, skill_tag: "", score: score ?? 0, requires_manual_review: score === null, points: points[i] })) }, ...extra,
  };
};
const formula = asked(3, i => i ? `Текст ${i + 1}` : "Сколько будет $\\frac{1}{2} + \\frac{1}{4}$?");
const small = [
  work("a1", "Болат Ермек", [0.5, 1, 1], [1, 2, 3]), work("a2", "Әбенова Іңкәр", [0, 1, null], [1, 2, 3]),
  work("b1", "Ким Виктор", [1, 0, 1], [1, 1, 1], { link_id: "l2", variant_name: "Variant B" }),
];

async function openAnalytics(page: Page, attempts: object[], variants: object, { width = 1280, locale = "ru" } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [`sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  const link = (id: string) => ({ id, class_id: `class ${id}`, token: id, url: "http://localhost/t/x", variant_name: "Variant A", is_active: true, settings: { allowed_students: [], deadline_at: null, timer_minutes: 0 }, created_at: "2026-10-20T10:00:00Z" });
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [["l1", "7А"], ["l2", "7Ә"]].map(([id, name]) => ({ id: `class ${id}`, name, is_active: true, created_at: "2026-09-01T09:00:00Z", web_class_members: [] })) } }));
  await page.route("**/api/tests/*/share", route => route.fulfill({ json: { links: [link("l1"), link("l2")] } }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { owner_id: teacher.id, topic: "Дроби", language: "russian", grade_level: "7", created_at: "2026-10-20T10:00:00Z", id: TEST_ID, title: "СОР 1: Дроби", status: "published", variants } } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts, summary: { count: 3, graded_count: 2, pending_review: 1, average: 50 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await page.locator(".kpi-row ~ .panel").locator("button[aria-expanded]").first().click();
}
const two = { "Variant A": formula, "Variant B": formula };
const block = (page: Page, name = "Поэлементный анализ") => page.getByRole("region", { name });
const excel = (page: Page) => block(page).getByRole("button", { name: "Скачать для Excel" });
const print = (page: Page) => block(page).getByRole("button", { name: "Печать" });
async function pdfPages(page: Page, name: string) {
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ format: "A4", preferCSSPageSize: true, path: process.env.SHOTS && `${process.env.SHOTS}/${name}.pdf` })), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
    const sheet = await pdf.getPage(i + 1), { width, height } = sheet.getViewport({ scale: 1 });
    const items = (await sheet.getTextContent()).items.flatMap(item => "str" in item && item.str.trim() ? [item] : []);
    return { landscape: width > height, width, right: Math.max(...items.map(item => item.transform[4] + item.width)), words: items.map(item => item.str.trim()), text: items.map(item => item.str).join(" ").replace(/\s+/g, " ") };
  }));
}

test("the file for Excel has a table of points for each class and variant", async ({ page }) => {
  await openAnalytics(page, small, two);
  const [download] = await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  expect(download.suggestedFilename()).toMatch(/^Поэлементный анализ СОР 1 Дроби \d\d\.\d\d\.\d{4}\.csv$/);
  expect((await readFile(await download.path(), "utf8")).split("\n")).toEqual([
    '\ufeff"Поэлементный анализ: СОР 1: Дроби"', "",
    // The evening of the 26th UTC is already the 27th in Almaty.
    '"7А · Вариант A · Сдано: 27.10.2026"',
    '"№";"Ученик";"1";"2";"3";"Балл";"Максимальный балл";"%"', '"";"Максимальный балл";"1";"2";"3";"";"";""',
    '"1";"Әбенова Іңкәр";"0";"2";"…";"…";"…";"…"', '"2";"Болат Ермек";"0,5";"2";"3";"5,5";"6";"91,67"',
    '"";"Набрано классом";"0,5";"4";"…";"";"";""', '"";"Можно было набрать";"2";"4";"…";"";"";""', '"";"Выполнение, %";"25";"100";"…";"";"";""', '"Средний результат проверенных работ: 91,67%"',
    expect.stringMatching(/^"… — у ответа нет отдельной оценки/), "",
    '"7Ә · Вариант B · Сдано: 27.10.2026"',
    '"№";"Ученик";"1";"2";"3";"Балл";"Максимальный балл";"%"', '"";"Максимальный балл";"1";"1";"1";"";"";""',
    '"1";"Ким Виктор";"1";"0";"1";"2";"3";"66,67"',
    '"";"Набрано классом";"1";"0";"1";"";"";""', '"";"Можно было набрать";"1";"1";"1";"";"";""', '"";"Выполнение, %";"100";"0";"100";"";"";""', '"Средний результат проверенных работ: 66,67%"',
  ]);
});

test("a failed download says so and can be tried again", async ({ page }) => {
  await openAnalytics(page, small, two);
  await page.evaluate(() => { const create = URL.createObjectURL; URL.createObjectURL = () => { URL.createObjectURL = create; throw new Error("no memory"); }; });
  await excel(page).click();
  await expect(block(page).getByRole("alert")).toHaveText("Не удалось создать файл. Попробуйте ещё раз.");
  await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  await expect(block(page).getByRole("alert")).toHaveCount(0);
});

test("works checked while the analytics is open are in the file, on paper and in the heat map", async ({ page }) => {
  const works = [...small];
  await openAnalytics(page, works, two);
  const heat = page.locator(".heatmap tbody tr").nth(1);
  await expect(heat.locator(".heat-total").first()).toHaveText("—");
  works[1] = work("a2", "Әбенова Іңкәр", [0, 1, 1], [1, 2, 3]);
  const [download] = await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  expect(await readFile(await download.path(), "utf8")).toContain('"1";"Әбенова Іңкәр";"0";"2";"3";"5";"6";"83,33"');
  await expect(heat.locator(".heat-total").first()).toHaveText("83%");
  // The works of the variant on screen were reset and another work of the other one came in.
  works.splice(0, 2, work("b2", "Новый Ученик", [1, 1, 1], [1, 1, 1], { link_id: "l2", variant_name: "Variant B" }));
  await print(page).click();
  await expect(page).toHaveTitle("printed");
  await expect(page.locator(".item-paper tbody tr:not(.item-class, .item-end) th")).toHaveText(["1. Ким Виктор", "2. Новый Ученик"]);
  await expect(page.getByText("По этому варианту ещё никто не сдал работу.")).toBeVisible();
});

test("when the works of the variant on screen were reset, the tabs still lead to the one that has works", async ({ page }) => {
  const works = [...small];
  await openAnalytics(page, works, two);
  await expect(page.locator(".heatmap")).toContainText("Болат Ермек");
  works.splice(0, 2);
  const [download] = await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  expect(await readFile(await download.path(), "utf8")).not.toContain("Болат Ермек");
  await expect(page.getByText("По этому варианту ещё никто не сдал работу.")).toBeVisible();
  await page.locator(".analytics .tabs").getByRole("button", { name: "Вариант B" }).click();
  await expect(page.locator(".heatmap")).toContainText("Ким Виктор");
  await expect(excel(page)).toBeVisible();
});

for (const [what, url] of [["results", `**/api/tests/${TEST_ID}/attempts?**`], ["classes", "**/api/classes"]]) {
  test(`when the ${what} do not load nothing comes out, and the next try works`, async ({ page }) => {
    await openAnalytics(page, small, two);
    let release = () => {};
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const fail = async (route: Route) => { await waiting; await route.fulfill({ status: 503, json: { error: "x" } }); };
    await page.route(url, fail);
    await print(page).click();
    await expect(block(page).getByRole("status")).toBeVisible();
    await expect(print(page)).toHaveAttribute("aria-disabled", "true");
    release();
    await expect(block(page).getByRole("alert")).toHaveText("Не удалось загрузить результаты.");
    await expect(page.locator(".item-paper")).toHaveCount(0);
    await expect(page).not.toHaveTitle("printed");
    await page.unroute(url, fail);
    await print(page).click();
    await expect(page.locator(".item-paper section")).toHaveCount(2);
    await expect(block(page).getByRole("alert")).toHaveCount(0);
  });
}

test("on paper only the tables are left, with the hardest questions and their topics", async ({ page }) => {
  await openAnalytics(page, small, two);
  await print(page).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".item-paper"), first = paper.locator("section").first();
  await expect(page.locator("h1")).toBeHidden();
  await expect(paper.locator("section")).toHaveCount(2);
  await expect(first.locator(".paper-title")).toHaveText("СОР 1: Дроби · Поэлементный анализ · 7А · Вариант A · Сдано: 27.10.2026");
  await expect(first.locator("tbody tr").nth(0).locator("td")).toHaveText(["0", "2", "…", "…", "…"]);
  await expect(first.locator("tbody tr").nth(1).locator("td")).toHaveText(["0.5", "2", "3", "5.5 / 6", "91.67"]);
  await expect(first.locator(".item-class").last().locator("td")).toHaveText(["25", "100", "…", "", ""]);
  await expect(first).toContainText("Средний результат проверенных работ: 91.67%");
  await expect(first).toContainText("и это не ноль");
  await expect(first).toContainText("Вопросы с самым низким результатомВопрос 1 (25%)");
  await expect(first).toContainText("(Обыкновенные дроби)");
  await expect(first.locator(".katex")).toHaveCount(1);
  await expect(paper).not.toContainText("@school.kz");
  const pages = await pdfPages(page, "small");
  expect(pages.map(sheet => [sheet.landscape, /7 ?[АӘ]/.exec(sheet.text)?.[0].replace(" ", "")])).toEqual([[true, "7А"], [true, "7Ә"]]);
  await page.emulateMedia({ media: "screen" });
  await page.mouse.click(5, 5);
  await expect(paper).toHaveCount(0);
});

test("a large class and a long test fit the paper and repeat the header", async ({ page }) => {
  const points = (count: number) => Array.from({ length: count }, (_, i) => i % 7 === 6 ? 3 : 1);
  const large = (questions: number, students: number) => Array.from({ length: students }, (_, k) =>
    work(`s${k}`, `Нұрмұхамбетова Айша ${k + 1}`, points(questions).map((_, i) => (i * 7 + k * 5) % 11 < 3 ? 0 : (i + k) % 13 === 0 ? 0.33 : 1), points(questions)));
  for (const [questions, students, tables] of [[30, 30, 1], [50, 45, 2]]) {
    await page.unrouteAll();
    await openAnalytics(page, large(questions, students), { "Variant A": asked(questions) });
    await print(page).click();
    await expect(page.locator(".item-paper")).toHaveCount(1);
    const pages = await pdfPages(page, `${questions}x${students}`);
    await expect(page.locator(".item-paper table")).toHaveCount(tables);
    // No number runs into the next cell.
    await page.emulateMedia({ media: "print" });
    await page.setViewportSize({ width: 1046, height: 718 }); // A4 landscape without the 10 mm margins
    expect(await page.locator(".item-paper tr:not(.item-end) td").evaluateAll(cells => cells.filter(cell => cell.scrollWidth > cell.clientWidth + 1).map(cell => cell.textContent))).toEqual([]);
    await page.emulateMedia({ media: null });
    const all = pages.map(sheet => sheet.text).join(" ");
    for (let k = 1; k <= students; k++) expect(all.match(new RegExp(`Айша ${k}(?!\\d)`, "g"))).toHaveLength(tables);
    for (const sheet of pages) {
      expect(sheet.landscape).toBe(true);
      expect(sheet.right).toBeLessThanOrEqual(sheet.width - 27);
      // The lines under the table too, when they come on a page of their own.
      expect(sheet.text).toMatch(/СОР 1: Дроби.*7 ?А.*Ученик.*Максимальный балл/);
    }
    expect(all).toMatch(/Выполнение\s?, %/);
    expect(all).toContain("Вопросы с самым низким результатом");
  }
});

test("on a phone both controls fit, in every language", async ({ page }) => {
  for (const [locale, name, buttons] of [["ru", "Поэлементный анализ", ["Скачать для Excel", "Печать"]], ["kk", "Сұрақтар бойынша талдау", ["Excel үшін жүктеу", "Басып шығару"]], ["en", "Item analysis", ["Download for Excel", "Print"]]] as const) {
    await page.unrouteAll();
    await openAnalytics(page, small, two, { width: 360, locale });
    await expect(block(page, name).getByRole("button")).toHaveText([...buttons]);
    for (const button of await block(page, name).getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(360);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    if (process.env.SHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${process.env.SHOTS}/phone-${locale}.png`, fullPage: true });
      await block(page, name).screenshot({ path: `${process.env.SHOTS}/block-${locale}.png` });
    }
  }
});

test("nothing to hand in, no controls", async ({ page }) => {
  await openAnalytics(page, [], two);
  await expect(page.getByText("По этому варианту ещё никто не сдал работу.")).toBeVisible();
  await expect(block(page)).toHaveCount(0);
});
