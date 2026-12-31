import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// The marks for the electronic journal against mocked Supabase Auth and API routes (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const question = { id: "q1", type: "multiple_choice", question: "1 + 1?", options: ["2", "3"], correct_answer: "2", explanation: "", skill_tag: "" };
const work = (id: string, student_name: string, percentage: number | null, link_id = "l1") => ({
  id: `a-${id}`, link_id, student_id: id, student_name, student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, answers: {}, submitted_at: "2026-10-24T09:30:00Z", integrity: null,
  result: { requires_manual_review: percentage === null, per_question: [{ id: "q1", skill_tag: "", score: 1, requires_manual_review: percentage === null }] },
});
const works = [work("s1", "Ілияс Аян", 72.5), work("s2", "Ибраев Али", null), work("s3", "Қасым Дана", 90), work("s4", "Ұзақ Ая", 39, "l2"), work("s5", "Ким Виктор", 64)];
const classRow = (id: string, students: [string, string][]) => ({ id, name: id, is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: students.map(([student, name]) => ({ id: student, email: `${student}@school.kz`, student_id: student, name })) });
const classes = [classRow("7А", [["s1", "Ілияс Аян"], ["s2", "Ибраев Али"], ["s3", "Қасым Дана"], ["s5", "Ким Виктор"], ["s6", "Әбенова Іңкәр"]]), classRow("7Б", [["s4", "Ұзақ Ая"]])];
const link = (id: string, class_id: string) => ({ id, token: id, url: `https://example.test/s/${id}`, variant_name: "Variant A", class_id, is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z" });

async function openMarks(page: Page, given = works) {
  const state = { fail: false, works: given };
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "Дроби", instructions: "", questions: [question] } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [link("l1", "7А"), link("l2", "7Б")] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes } }));
  // The journal page holds only the first works; the list must have them all.
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => {
    const all = route.request().url().includes("all=true");
    return all && state.fail ? route.fulfill({ status: 503, json: { error: "down" } })
      : route.fulfill({ json: { attempts: all ? state.works : state.works.slice(0, 2), summary: { count: 5, graded_count: 4, pending_review: 1, average: 66.38 }, page: 0, page_size: 2, total_pages: 3, has_more: true } });
  });
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  return state;
}
const panel = (page: Page) => page.locator(".mark-list");
const toggle = (page: Page) => page.getByRole("button", { name: "Оценки для журнала" });

test("the marks of a class are listed by the alphabet, copied and saved for Excel", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openMarks(page);
  await toggle(page).click();
  const rows = panel(page).getByRole("listitem");
  await expect(panel(page).getByLabel("Класс или ссылка")).toHaveValue("7А");
  await expect(panel(page)).toContainText("5 (85–100%), 4 (65–84%), 3 (40–64%), 2 (0–39%)");
  const lines = ["1. Әбенова Іңкәр — Работа не сдана", "2. Ибраев Али — Ожидает проверки", "3. Ким Виктор — 3 (64%)", "4. Қасым Дана — 5 (90%)", "5. Ілияс Аян — 4 (72.5%)"];
  await expect(rows).toHaveText(lines.map(line => line.replace(" — ", "")));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await panel(page).getByRole("button", { name: "Скопировать" }).click();
  await expect(panel(page).getByRole("status")).toHaveText("Список скопирован.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`Оценки для журнала\nТест: Дроби\n7А\n\n${lines.join("\n")}`);

  const [download] = await Promise.all([page.waitForEvent("download"), panel(page).getByRole("button", { name: "Скачать для Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Оценки для журнала Дроби 7А \d\d\.\d\d\.\d{4}\.csv$/);
  expect(await readFile(await download.path(), "utf8")).toBe([
    '\ufeff"№";"Ученик";"Оценка (2–5)";"Оценка (%)"', '"1";"Әбенова Іңкәр";"Работа не сдана";""', '"2";"Ибраев Али";"Ожидает проверки";""',
    '"3";"Ким Виктор";"3";"64"', '"4";"Қасым Дана";"5";"90"', '"5";"Ілияс Аян";"4";"72,5"',
  ].join("\n"));

  await panel(page).getByLabel("Класс или ссылка").selectOption("7Б");
  await expect(rows).toHaveText(["1. Ұзақ Ая2 (39%)"]);
  await expect(panel(page).getByRole("status")).toHaveCount(0);
});

test("the list starts with the class that has works and keeps the choice after a refresh", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await openMarks(page, [works[3]]);
  await toggle(page).click();
  const choice = panel(page).getByLabel("Класс или ссылка"), rows = panel(page).getByRole("listitem");
  await expect(choice).toHaveValue("7Б");
  // Works of the first class arrive: the list on the screen is still that of 7Б.
  const refresh = async (given: typeof works) => {
    state.works = given;
    await Promise.all([page.waitForResponse(/all=true/), page.locator(".kpi-refresh button").click()]);
    await expect(panel(page).getByRole("button", { name: "Скопировать" })).toBeVisible();
  };
  await refresh(works);
  await expect(choice).toHaveValue("7Б");
  await expect(rows).toHaveCount(1);
  await choice.selectOption("Все");
  await refresh(works);
  await expect(choice).toHaveValue("");
  await expect(rows).toHaveCount(6);
  await panel(page).getByRole("button", { name: "Скопировать" }).click();
  await expect(panel(page).getByRole("status")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Оценки для журнала\nТест: Дроби\n\n1\. /);
});

test("failures are explained: nothing loaded, then nothing copied", async ({ page }) => {
  const state = await openMarks(page);
  state.fail = true;
  await toggle(page).click();
  await expect(panel(page).getByRole("alert")).toContainText("Не удалось загрузить результаты.");
  await expect(panel(page).getByRole("button", { name: "Скопировать" })).toHaveCount(0);
  state.fail = false;
  await panel(page).getByRole("button", { name: "Обновить" }).click();
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await panel(page).getByRole("button", { name: "Скопировать" }).click();
  await expect(panel(page).getByRole("alert")).toHaveText("Не удалось скопировать. Выделите текст и скопируйте его вручную.");
  await expect(panel(page).getByRole("textbox")).toBeFocused();
});
