import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

// The reminder for students who have not submitted, on the Results tab against mocked Supabase Auth and API routes.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const settings = { allowed_students: [], deadline_at: "2099-12-28T13:00:00.000Z", timer_minutes: 0, strict_mode: false, leave_limit: 2 };
const link = (id: string, changes = {}) => ({ id, token: id, url: `https://example.com/s/${id}`, variant_name: "Variant A", class_id: "a", is_active: true, settings, created_at: "2026-10-20T10:00:00Z", outdated: null, ...changes });
const member = (id: string, name: string | null) => ({ id, email: `${id}@school.kz`, student_id: id, name, created_at: "2026-09-01T00:00:00Z" });
const group = (id: string, name: string, members: ReturnType<typeof member>[]) => ({ id, name, is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: members });
const work = (id: string, percentage = 100) => ({ id: `w-${id}`, link_id: "one", student_id: id, student_name: id === "s1" ? "=Айжан" : id, csv_student_name: id === "s1" ? "'=Айжан" : id, student_email: `${id}@school.kz`, csv_student_email: `${id}@school.kz`, variant_name: "Variant A", percentage, answers: {}, result: { per_question: [] }, submitted_at: "2026-10-24T09:30:00Z" });
const pupils = [member("s1", "Айжан"), member("s2", "Болат *Ким*"), member("s3", "Вера"), member("s4", null)];

async function openResults(page: Page, state: { links: unknown[]; classes: unknown[]; works: ReturnType<typeof work>[]; status?: string }, width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await page.clock.install();
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  const question = { id: "q", type: "multiple_choice", question: "1/2 + 1/2", options: ["1", "2"], correct_answer: "1", explanation: "", skill_tag: "дроби" };
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Бөлшектер: 1/2", topic: "", language: "kazakh", grade_level: "", status: state.status ?? "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "", instructions: "", questions: [question] } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: state.links } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: state.classes } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, route => route.fulfill({ json: { attempts: state.works, summary: { count: state.works.length, graded_count: state.works.length, pending_review: 0, average: 100 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  await page.getByRole("button", { name: "Результаты" }).click();
}
const remind = (page: Page, name: string) => page.getByRole("button", { name: `Напомнить: ${name}` });

test("a teacher checks the reminder, edits it, copies it and sends it to WhatsApp", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = { links: [link("one"), link("two", { created_at: "2026-10-21T10:00:00Z" })], classes: [group("a", "7А", pupils)], works: [work("s1")] };
  await openResults(page, state);
  await remind(page, "7А").click();
  // The interface is Russian, the test is Kazakh. Nobody's email gets into the class chat.
  const field = page.getByLabel("Текст сообщения");
  const message = (...names: string[]) => `Тест туралы еске саламыз: Бөлшектер: 1/2\nСоңғы мерзім: 28 желтоқсан, 18:00\nhttps://example.com/s/two\n\nМына оқушылардың жұмысын күтіп отырмыз:\n${names.join("\n")}\n\nМұғалімнің сынып тізіміндегі поштаңызбен Google арқылы кіріңіз.\nБірдеңе шықпай жатса, мұғалімге жазыңыз.`;
  await expect(field).toHaveValue(message("Болат Ким", "Вера"));
  await expect(page.getByText("У класса несколько открытых ссылок (2). В сообщении та, что создана 21 окт., 15:00 (Вариант A).")).toBeVisible();
  await expect(page.getByText("Учеников без имени в списке класса: 1.")).toBeVisible();

  await field.fill("Болат, Вера, ждём вас & ваши работы");
  const whatsapp = page.getByRole("link", { name: "Отправить в WhatsApp" });
  await expect(whatsapp).toHaveAttribute("href", `https://wa.me/?text=${encodeURIComponent("Болат, Вера, ждём вас & ваши работы")}`);
  await page.getByRole("button", { name: "Скопировать", exact: true }).click();
  await expect(page.getByText("Сообщение скопировано.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Болат, Вера, ждём вас & ваши работы");

  // Somebody submits meanwhile: the teacher's text stays, with a warning and a way to get the new one.
  const changed = page.getByText("Пока вы правили текст, список или ссылка изменились.");
  await expect(changed).toHaveCount(0);
  state.works = [work("s1"), work("s2")];
  await page.clock.runFor(10_500);
  await expect(changed).toBeVisible();
  await expect(field).toHaveValue("Болат, Вера, ждём вас & ваши работы");
  await page.getByRole("button", { name: "Составить текст заново" }).click();
  // One name is left, but a student without a name is missing too: the heading stays plural.
  await expect(field).toHaveValue(message("Вера"));
  await expect(changed).toHaveCount(0);
  // A text nobody edited follows the results; once everyone has submitted there is nothing to remind of.
  state.works = ["s1", "s2", "s3", "s4"].map(id => work(id));
  await page.clock.runFor(10_500);
  await expect(page.getByText("Сдали все ученики класса.")).toBeVisible();
  await expect(remind(page, "7А")).toHaveCount(0);
  await expect(field).toHaveCount(0);
});

test("a link with an earlier version of the test is used with a warning, and only when there is no current one", async ({ page }) => {
  const state = {
    links: [link("old", { outdated: 2 }), link("b-old", { class_id: "b", outdated: 0, created_at: "2026-10-22T10:00:00Z" }), link("b-new", { class_id: "b" })],
    classes: [group("a", "7А", [member("s3", "Вера")]), group("b", "7Б", [member("b1", "Дана")])], works: [],
  };
  await openResults(page, state);
  const warning = page.getByText("Кто откроет её, получит старую версию");
  await remind(page, "7Б").click();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(/\/s\/b-new\n/);
  await expect(warning).toHaveCount(0);
  await remind(page, "7Б").click();
  await remind(page, "7А").click();
  await expect(warning).toContainText("отличаются 2 вопроса.");
  await expect(page.getByText("Чтобы дать изменённый тест, создайте новую ссылку на вкладке «Поделиться».")).toBeVisible();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(/\/s\/old\n\nМына оқушының жұмысын/);
  await expect(page.getByRole("link", { name: "Отправить в WhatsApp" })).toBeVisible();
  // The names and the message are copied by buttons with different labels.
  await expect(page.getByRole("button", { name: "Скопировать список: 7А" })).toHaveText("Скопировать список");
  await expect(page.getByRole("button", { name: "Скопировать", exact: true })).toHaveCount(1);
});

test("a class whose link does not work gets an explanation instead of a reminder", async ({ page }) => {
  const past = { ...settings, deadline_at: "2026-01-01T00:00:00.000Z" };
  const state = {
    links: [link("one"), link("closed", { class_id: "b", is_active: false }), link("past", { class_id: "c", settings: past })],
    classes: [group("a", "7А", pupils), group("b", "7Б", [member("b1", "Дана"), member("b2", "Ерлан")]), group("c", "7В", [member("c1", "Жанна")])],
    works: [{ ...work("b1"), link_id: "closed" }],
  };
  await openResults(page, state);
  const row = (name: string) => page.locator(".not-submitted", { has: page.getByText(name, { exact: true }) });
  await expect(row("7Б")).toContainText("Ссылка для этого класса закрыта.");
  await expect(row("7В")).toContainText("Срок сдачи прошёл.");
  await expect(page.getByRole("button", { name: /^Напомнить/ })).toHaveCount(1);
  await expect(remind(page, "7А")).toBeVisible();
});

test("an unpublished test offers no reminder", async ({ page }) => {
  await openResults(page, { links: [link("one")], classes: [group("a", "7А", pupils)], works: [], status: "draft" });
  await expect(page.getByText("Чтобы напомнить ученикам, опубликуйте тест")).toBeVisible();
  await expect(remind(page, "7А")).toHaveCount(0);
});

for (const width of [320, 390]) {
  test(`a long list fits a ${width}px phone: it is copied by hand when the browser refuses, without WhatsApp`, async ({ page }) => {
    await page.addInitScript(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
    const many = Array.from({ length: 100 }, (_, i) => member(`s${i}`, `Нурмухамедова Айгерим ${i}`));
    await openResults(page, { links: [link("one")], classes: [group("a", "7А", many)], works: [] }, width);
    await remind(page, "7А").click();
    const field = page.getByLabel("Текст сообщения");
    await expect(page.getByText("Для кнопки WhatsApp текст слишком длинный")).toBeVisible();
    await expect(page.getByRole("link", { name: "Отправить в WhatsApp" })).toHaveCount(0);
    await page.getByRole("button", { name: "Скопировать", exact: true }).click();
    await expect(page.getByText("Выделите текст и скопируйте его вручную")).toBeVisible();
    await expect(field).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await field.fill("Ждём ваши работы");
    await expect(page.getByRole("link", { name: "Отправить в WhatsApp" })).toBeVisible();
  });
}

test("the journal is downloaded as a file that Excel with Russian settings opens in columns", async ({ page }) => {
  await openResults(page, { links: [link("one")], classes: [group("a", "7А", pupils)], works: [work("s1", 87.5)] });
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Excel|CSV/ }).last().click()]);
  expect(download.suggestedFilename()).toMatch(/^Журнал результатов Бөлшектер 1 2 \d\d\.\d\d\.\d{4}\.csv$/);
  const lines = (await readFile(await download.path(), "utf8")).split("\n");
  expect(lines[0]).toBe('\ufeff"Ученик";"Почта";"Вариант";"Оценка (%)";"Оценка (2–5)";"Сдано";"Уходов со страницы";"Вне теста (с)";"Вставок";"Копирований";"Автосдача"');
  expect(lines[1]).toMatch(/^"'=Айжан";"s1@school\.kz";"Вариант A";"87,5";"";"24\.10\.2026, 14:30";/);
  expect(lines).toHaveLength(2);
});
