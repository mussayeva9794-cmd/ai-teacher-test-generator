import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// Taking a class's progress table out of the site, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const small = {
  columns: [{ id: "t1", title: "Дроби; часть 1" }, { id: "t2", title: "Проценты" }],
  rows: [{ name: "Әбенова Іңкәр", email: "inkar@school.kz", cells: [45.4, 80], average: 63, trend: 35 },
    { name: "Ким Виктор", email: "viktor@school.kz", cells: ["pending", null], average: null, trend: null }],
};
const big = (tests: number) => ({
  columns: Array.from({ length: tests }, (_, i) => ({ id: `t${i}`, title: `Тест номер ${i + 1}` })),
  rows: Array.from({ length: 30 }, (_, i) => ({ name: `Ученик ${i + 1}`, email: `s${i}@school.kz`, cells: Array.from({ length: tests }, () => 70), average: 70, trend: 0 })),
});

async function openClasses(page: Page, progress: object, { width = 1280 } = {}) {
  await page.setViewportSize({ width, height: 844 });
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
  await page.getByRole("button", { name: "Успеваемость" }).click();
}
const excel = (page: Page) => page.getByRole("button", { name: "Скачать для Excel" });
const print = (page: Page) => page.getByRole("button", { name: "Распечатать" });

test("the file repeats the table on screen", async ({ page }) => {
  await openClasses(page, small);
  await expect(page.locator(".progress-table tbody tr").first().locator("td")).toHaveText(["45", "80", "63%", "+35"]);
  const [download] = await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  expect(download.suggestedFilename()).toMatch(/^Успеваемость 7 А \d\d\.\d\d\.\d{4}\.csv$/);
  expect(await readFile(await download.path(), "utf8")).toBe([
    '\ufeff"Ученик";"Почта";"1. Дроби; часть 1";"2. Проценты";"Среднее (%)";"Динамика"',
    '"Әбенова Іңкәр";"inkar@school.kz";"45";"80";"63";"35"',
    '"Ким Виктор";"viktor@school.kz";"на проверке";"";"";""',
  ].join("\n"));
});

test("a failed download leaves the table in place and can be tried again", async ({ page }) => {
  await openClasses(page, small);
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = () => { URL.createObjectURL = create; throw new Error("no memory"); };
  });
  await excel(page).click();
  await expect(page.locator(".error[role=alert]")).toHaveText("Не удалось создать файл. Попробуйте ещё раз.");
  await expect(page.locator(".progress-table")).toBeVisible();
  await Promise.all([page.waitForEvent("download"), excel(page).click()]);
  await expect(page.locator(".error[role=alert]")).toHaveCount(0);
});

test("nothing to take out, no buttons", async ({ page }) => {
  await openClasses(page, { columns: [], rows: [{ name: "Ким Виктор", email: "viktor@school.kz", cells: [], average: null, trend: null }] });
  await expect(page.getByText("Этот класс ещё не писал ваших тестов.")).toBeVisible();
  await expect(excel(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
});

test("on paper only the table is left, and the page comes back afterwards", async ({ page }) => {
  await openClasses(page, small);
  await print(page).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".progress-paper");
  await expect(page.locator("h1")).toBeHidden();
  await expect(paper.locator(".paper-title")).toHaveText(/^7\/А · Успеваемость · \d\d\.\d\d\.\d{4}$/);
  await expect(paper.locator("tbody tr")).toHaveText([/^Әбенова Іңкәр458063%\+35$/, /^Ким Виктор…——$/]);
  await expect(paper.getByRole("listitem")).toHaveText(["Дроби; часть 1", "Проценты"]);
  await expect(paper).toContainText("… — на проверке");
  await expect(paper).toContainText("Пустая клетка — ученик не писал тест");
  await expect(paper).not.toContainText("@school.kz");
  await page.emulateMedia({ media: "screen" });
  await expect(paper).toBeHidden();
  await page.mouse.click(5, 5);
  await expect(paper).toHaveCount(0);
});

test("many tests are printed as several tables that fit across A4", async ({ page }) => {
  await openClasses(page, big(30));
  await print(page).click();
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 688, height: 1017 }); // A4 without the 14 mm margins
  const tables = page.locator(".progress-paper table");
  await expect(tables).toHaveCount(3);
  await expect(tables.locator("thead tr:last-child th")).toHaveCount(3 + 30 + 2);
  await expect(tables.getByRole("columnheader", { name: "Среднее" })).toHaveCount(1);
  await expect(page.locator(".progress-paper li")).toHaveCount(30);
  await expect(page.locator(".progress-paper")).not.toContainText("Пустая клетка"); // everyone took every test
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(688);
  expect(await page.locator(".progress-paper section").nth(1).evaluate(element => getComputedStyle(element).breakBefore)).toBe("page");
  expect(await page.locator(".progress-paper thead").first().evaluate(element => getComputedStyle(element).display)).toBe("table-header-group");
});

test("on a phone the buttons fit and are easy to press", async ({ page }) => {
  await openClasses(page, big(12), { width: 360 });
  for (const button of [excel(page), print(page)]) {
    const box = (await button.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(box.height).toBeGreaterThanOrEqual(40);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
