import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// Sheets for a parents' meeting from the class progress, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const column = (n: number, title = `Тест номер ${n}`) => ({ id: `t${n}`, title, date: new Date(Date.UTC(2026, 8, n, 20)).toISOString() });
const row = (name: string | null, email: string, cells: (number | "pending" | null)[], average: number | null = null) => ({ name, email, cells, average, trend: null });
const small = {
  columns: [column(1, "Дроби"), column(2, "Проценты")],
  rows: [row("Әбенова Іңкәр", "inkar@school.kz", [45.4, 80], 63), row("Ким Виктор", "viktor@school.kz", ["pending", null]),
    row("Садыкова Дана", "dana@school.kz", [91, 38], 65), row(null, "new@school.kz", [17, null], 17)],
};
const big = (students: number, tests: number) => ({
  columns: Array.from({ length: tests }, (_, i) => column(i + 1)),
  rows: Array.from({ length: students }, (_, i) => row(`Ученик ${i + 1}`, `s${i}@school.kz`, Array(tests).fill(70), 70)),
});

async function openClasses(page: Page, progress: object, { width = 1280, locale = "ru", button = "Успеваемость" } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [{ id: "c1", name: "7/А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: [] }] } }));
  await page.route("**/api/classes/c1/progress", route => route.fulfill({ json: progress }));
  await page.goto("/classes");
  await page.getByRole("button", { name: button }).click();
}
const sheetsButton = (page: Page) => page.getByRole("button", { name: "Листки для родителей" });
// The last row of the table holds the average and the signature.
const testRows = "tbody tr:not(.sheet-end-row)";
const sheets = (page: Page) => page.locator(".parent-sheet");
/** The text of each printed page. */
async function pdfPages(page: Page) {
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, format: "A4" })), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) =>
    (await (await pdf.getPage(i + 1)).getTextContent()).items.map(item => "str" in item ? `${item.str}${item.hasEOL ? " " : ""}` : "").join("").replace(/\s+/g, " ")));
}

test("each student gets a sheet with their own results only", async ({ page }) => {
  await openClasses(page, small);
  await sheetsButton(page).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("h1")).toBeHidden();
  await expect(sheets(page)).toHaveCount(4);
  const inkar = sheets(page).nth(0), viktor = sheets(page).nth(1);
  await expect(inkar.locator(".paper-title")).toHaveText(/^Әбенова Іңкәр7\/А · Дата\sпечати:\s\d\d\.\d\d\.\d{4}Предмет, учитель:$/);
  // The evening of 1 September UTC is already the 2nd in Almaty; two results are too few for a class average.
  await expect(inkar.locator(testRows)).toHaveText(["02.09.2026Дроби45%51%", "03.09.2026Проценты80%—"]);
  await expect(inkar).toContainText("Средний результат: 63%. Последний проверенный результат выше первого: было 45%, стало 80%.");
  await expect(inkar).toContainText("Среднее по классу указано только там, где проверено не меньше трёх работ.");
  await expect(viktor.locator(testRows)).toHaveText(["02.09.2026Дробина проверке51%", "03.09.2026Процентынет работы—"]);
  await expect(viktor).toContainText("Проверенных работ пока нет");
  await expect(sheets(page).nth(2)).toContainText("Последний проверенный результат ниже первого: было 91%, стало 38%.");
  const names = ["Әбенова", "Ким", "Садыкова"];
  for (const [i, text] of (await sheets(page).allTextContents()).entries()) {
    expect(text).not.toContain("@");
    expect(names.filter(name => text.includes(name))).toEqual(names.slice(i, i + 1));
  }
});

test("a student without a name is found by the number of the sheet", async ({ page }) => {
  await openClasses(page, small, { width: 360 });
  await page.getByText("Чьи листки с номерами").click();
  await expect(page.locator(".sheet-numbers li")).toHaveText(["Листок № 4: new@school.kz"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await sheetsButton(page).click();
  await page.emulateMedia({ media: "print" });
  await expect(sheets(page).nth(3).locator(".paper-title")).toContainText(/Имя и фамилия ученика:.*Листок № 4/);
  await expect(sheets(page).nth(0)).not.toContainText("Листок №");
  await expect(page.locator(".sheet-numbers")).toBeHidden();
});

test("the whole table and the sheets never print together", async ({ page }) => {
  await openClasses(page, small);
  const table = page.locator(".progress-paper .paper-score").first();
  await sheetsButton(page).click();
  await expect(sheets(page)).toHaveCount(4);
  await expect(table).toHaveCount(0);
  await page.getByRole("button", { name: "Распечатать" }).click();
  await expect(sheets(page)).toHaveCount(0);
  await expect(table).toHaveCount(1);
  await sheetsButton(page).click();
  await expect(table).toHaveCount(0);
  await expect(page.locator(".progress-paper")).toHaveCount(1);
  await page.mouse.click(5, 5);
  await expect(page.locator(".progress-paper")).toHaveCount(0);
});

test("several short sheets share a page, and the name is in the repeating table header", async ({ page }) => {
  await openClasses(page, big(8, 3));
  await sheetsButton(page).click();
  expect(await pdfPages(page)).toHaveLength(2); // four to a page
  await expect(sheets(page).first()).toHaveCSS("break-inside", "auto"); // paper rules stay on paper
  await page.emulateMedia({ media: "print" });
  await expect(sheets(page).first()).toHaveCSS("break-inside", "avoid");
  await expect(sheets(page).locator("thead").first()).toHaveCSS("display", "table-header-group");
});

const longTitle = "Квадраттық теңдеулер және оларды шешу тәсілдері: бекіту жұмысы";
for (const [title, from, to, onPages] of [["Тест", 33, 40, [1, 2]], ["Тест", 70, 78, [2, 3]], [longTitle, 18, 26, [1, 2]], [longTitle, 42, 47, [2, 3]]] as const) {
  test(`no printed page is without the student's name: ${from}-${to} tests, title of ${title.length} letters`, async ({ page }) => {
    let tests = 0;
    const data = () => {
      const progress = big(1, tests);
      progress.columns.forEach(test => { test.title = title; });
      return progress;
    };
    tests = from;
    await openClasses(page, data());
    await page.route("**/api/classes/c1/progress", route => route.fulfill({ json: data() }));
    const lengths = new Set<number>();
    for (; tests <= to; tests += 1) {
      await page.getByRole("button", { name: "Скрыть успеваемость" }).click();
      await page.getByRole("button", { name: "Успеваемость", exact: true }).click();
      await sheetsButton(page).click();
      await expect(sheets(page).locator(testRows)).toHaveCount(tests);
      const pages = await pdfPages(page);
      lengths.add(pages.length);
      for (const [i, text] of pages.entries()) expect(text, `${tests} tests, page ${i + 1}`).toContain("Ученик 1");
      expect(pages.at(-1)).toContain("Комментарий учителя");
    }
    expect([...lengths]).toEqual(onPages); // the range goes over the end of the page
  });
}

test("long names and titles stay within A4", async ({ page }) => {
  const data = big(2, 2);
  data.columns[0].title = "Оченьдлинноеназваниебезпробелов".repeat(6);
  data.rows[0].name = "Абдрахманова-Нурмухамбетова ".repeat(5).trim();
  await openClasses(page, data);
  await sheetsButton(page).click();
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 688, height: 1017 }); // A4 without the 14 mm margins
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(688);
  for (const cell of await sheets(page).first().locator("th, td").all()) {
    expect(await cell.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("an empty class has nothing to print", async ({ page }) => {
  await openClasses(page, { ...small, rows: [] });
  await expect(page.locator(".progress-table")).toBeVisible();
  await expect(sheetsButton(page)).toHaveCount(0);
});

for (const [locale, button, title, missed] of [["ru", "Успеваемость", "Листки для родителей", "нет работы"], ["kk", "Үлгерім", "Ата-аналарға арналған парақшалар", "жұмысы жоқ"], ["en", "Progress", "Sheets for parents", "no work"]]) {
  test(`the button fits a phone and the sheet is in the language of the page: ${locale}`, async ({ page }) => {
    await openClasses(page, small, { width: 360, locale, button });
    const box = (await page.getByRole("button", { name: title }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeGreaterThanOrEqual(40);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.getByRole("button", { name: title }).click();
    await page.emulateMedia({ media: "print" });
    await expect(sheets(page).nth(1).locator(testRows).nth(1)).toContainText(missed);
  });
}
