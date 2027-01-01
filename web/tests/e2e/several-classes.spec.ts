import { expect, test, type Page } from "@playwright/test";
import { parseSettings } from "../../lib/assessment";
import { dictionaries } from "../../lib/i18n/dictionaries";
import { outdatedQuestions } from "../../lib/outdated-link";
import type { ShareSettings, TestVariant } from "../../lib/types";

// One test for several classes, against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const question = { id: "q1", type: "multiple_choice" as const, question: "Сколько будет 2 + 3?", options: ["4", "5"], correct_answer: "5", explanation: "", skill_tag: "счёт" };
const variant: TestVariant = { title: "Дроби", instructions: "", questions: [question] };
const cls = (id: string, name: string, members = 24, is_active = true) => ({ id, name, is_active, created_at: "", web_class_members: Array.from({ length: members }, (_, i) => ({ id: `${id}${i}`, email: `s${i}@example.com`, student_id: null, created_at: "" })) });
const CLASSES = [cls("a", "7А"), cls("b", "7Б", 26), cls("v", "7В", 25), cls("g", "8Г", 0), cls("old", "6А", 20, false)];
type Link = { id: string; token: string; url: string; variant_name: string; class_id: string | null; is_active: boolean; created_at: string; settings: ShareSettings };
const formSettings: ShareSettings = { allowed_students: [], deadline_at: null, timer_minutes: 0, one_question_at_a_time: true, randomize: true, reveal_score: false, reveal_answers: false, strict_mode: false, leave_limit: 2, question_seconds: 90, require_fullscreen: true };
const link = (id: string, extra: Partial<Link> = {}): Link => ({ id, token: id, url: `https://example.com/s/${id}-0123456789abcdef0123456789abcdef`, variant_name: "Variant A", class_id: "a", is_active: true, created_at: "2026-10-20T10:00:00Z", settings: parseSettings(formSettings), ...extra });

async function openShare(page: Page, { classes = CLASSES, links = [] as Link[], width = 360, locale = "ru" as keyof typeof dictionaries, language = "russian" } = {}) {
  const state = {
    stored: { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language, grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": variant } as Record<string, TestVariant> },
    links: links.map(row => ({ row, given: variant })), posts: [] as Record<string, unknown>[], log: [] as string[], fails: [] as string[], loses: [] as string[], listFails: false, delay: 0,
  };
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => {
    if (route.request().method() === "PATCH") { state.log.push("save"); state.stored = { ...state.stored, ...route.request().postDataJSON() }; }
    return route.fulfill({ json: { test: state.stored } });
  });
  // As the real route: settings are corrected, a link keeps the questions of its moment.
  await page.route(`**/api/tests/${TEST_ID}/share`, async route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      state.posts.push(body); state.log.push(`link ${body.class_id}`);
      if (state.delay) await new Promise(resolve => setTimeout(resolve, state.delay));
      if (state.fails.includes(body.class_id)) return route.fulfill({ status: 503, json: { error: "Could not create a share link." } });
      const row = link(`new${state.posts.length}`, { variant_name: body.variant_name, class_id: body.class_id, settings: parseSettings(body.settings) });
      state.links.unshift({ row, given: state.stored.variants[body.variant_name] });
      return state.loses.includes(body.class_id) ? route.abort("connectionreset") : route.fulfill({ json: { token: row.token, url: row.url } });
    }
    if (state.listFails) return route.fulfill({ status: 503, json: { error: "Could not load links." } });
    return route.fulfill({ json: { links: state.links.map(({ row, given }) => ({ ...row, outdated: row.is_active ? outdatedQuestions(given, state.stored.variants[row.variant_name], row.settings) : null })) } });
  });
  await page.route("**/api/links/*", route => {
    const id = route.request().url().split("/").pop();
    for (const item of state.links) if (item.row.id === id) item.row = { ...item.row, ...route.request().postDataJSON() };
    return route.fulfill({ json: { link: {} } });
  });
  await page.route("**/api/classes", route => route.fulfill({ json: { classes } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  await page.getByRole("button", { name: dictionaries[locale].testPage.tabShare }).click();
  return state;
}
const audience = (page: Page) => page.getByLabel("Кому доступен тест");
const more = (page: Page) => page.getByRole("group", { name: "Дать и другим классам с теми же настройками" });
const createMany = (page: Page) => page.getByRole("button", { name: "Создать и скопировать ссылки", exact: true });
const card = (page: Page, id: string) => page.locator(".list-item", { hasText: `/s/${id}-` });
const url = (n: number) => link(`new${n}`).url;
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
const fits = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
async function chooseThree(page: Page) {
  await audience(page).selectOption("a");
  await more(page).getByLabel("7Б (26)").check();
  await more(page).getByLabel("7В (25)").check();
}

for (const width of [360, 1280]) test(`three classes get three links with the same settings in one press at ${width}px`, async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await openShare(page, { width });
  await audience(page).selectOption("a");
  await expect(more(page).getByRole("checkbox")).toHaveCount(3); // neither 7А itself nor the archived class
  await expect(more(page).getByLabel("8Г (нет учеников)")).toBeDisabled();
  // By keyboard.
  await more(page).getByLabel("7Б (26)").focus();
  await page.keyboard.press("Space");
  await more(page).getByLabel("7В (25)").check();
  await expect(page.getByText("Каждый класс получит свою ссылку: 7А, 7Б, 7В.")).toBeVisible();
  await page.getByLabel("Таймер, минут").fill("40");
  await page.getByLabel("Дедлайн").fill("2099-12-28T18:00");
  await page.getByLabel(dictionaries.ru.testPage.strict).check();
  await page.getByLabel(dictionaries.ru.testPage.revealScore).check();
  await fits(page, width);
  await createMany(page).click();

  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В. Сообщение со ссылками скопировано." })).toBeVisible();
  const settings = { ...formSettings, deadline_at: "2099-12-28T13:00:00.000Z", timer_minutes: 40, strict_mode: true, reveal_score: true };
  expect(state.posts).toEqual(["a", "b", "v"].map(class_id => ({ variant_name: "Variant A", class_id, allow_any_student: false, settings })));
  for (const [n, name] of [[1, "7А"], [2, "7Б"], [3, "7В"]] as const) await expect(card(page, `new${n}`)).toContainText(`Класс: ${name}`);

  const expected = new RegExp(`^Тест: Дроби\n7А: ${url(1)}\n7Б: ${url(2)}\n7В: ${url(3)}\nСрок сдачи: 28 декабря.* 18:00\nВремя на выполнение: 40 минут\n`);
  expect(await clipboard(page)).toMatch(expected);
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(expected);
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.getByRole("button", { name: "Скопировать", exact: true }).click();
  await expect(page.getByText("Сообщение скопировано.", { exact: true })).toBeVisible();
  expect(await clipboard(page)).toMatch(expected);
  await fits(page, width);

  // One more press makes nothing new; other settings do.
  await createMany(page).click();
  await expect(createMany(page)).toBeEnabled();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В." })).toBeVisible();
  expect(state.posts).toHaveLength(3);
  await page.getByLabel("Таймер, минут").fill("20");
  await expect(page.getByLabel("Текст сообщения")).toHaveCount(0);
  await expect(page.getByText("Уже есть ссылка с другим вариантом или настройками, появится ещё одна: 7А, 7Б, 7В.")).toBeVisible();
});

for (const width of [360, 1280]) test(`when one class fails, the next press creates only its link at ${width}px`, async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await openShare(page, { width });
  state.fails = ["b"];
  await chooseThree(page);
  await createMany(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Без ссылки: 7Б. Не удалось создать ссылку." })).toBeVisible();
  await expect(page.getByText("Ссылки готовы: 7А, 7В.")).toBeVisible();
  await expect(page.getByText("Без ссылки: 7Б. Нажмите кнопку ещё раз: создадутся только недостающие.")).toBeVisible();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(new RegExp(`\n7А: ${url(1)}\n7В: ${url(3)}\n`));
  await fits(page, width);

  state.fails = [];
  await createMany(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В." })).toBeVisible();
  await expect(page.getByText("Без ссылки:")).toHaveCount(0);
  expect(state.posts.map(post => post.class_id)).toEqual(["a", "b", "v", "b"]);
  expect(state.posts[3]).toEqual({ ...state.posts[0], class_id: "b" });
  expect(await clipboard(page)).toContain(`\n7А: ${url(1)}\n7Б: ${url(4)}\n7В: ${url(3)}\n`);
});

test("a lost answer does not lead to a second link", async ({ page }) => {
  const state = await openShare(page);
  state.loses = ["b"];
  await chooseThree(page);
  await createMany(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В." })).toBeVisible();
  expect(state.posts).toHaveLength(3);
});

test("without the list of existing links nothing is created", async ({ page }) => {
  const state = await openShare(page);
  await chooseThree(page);
  state.listFails = true;
  await createMany(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Не удалось загрузить ссылки." })).toBeVisible();
  expect(state.posts).toEqual([]);
  state.listFails = false;
  await createMany(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В." })).toBeVisible();
  expect(state.posts).toHaveLength(3);
});

test("unsaved edits are saved once before the first link, and a double press creates nothing twice", async ({ page }) => {
  const state = await openShare(page);
  state.delay = 150;
  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByLabel("Формулировка").fill("Сколько будет 1 + 4?");
  await page.getByRole("button", { name: "Поделиться" }).click();
  await chooseThree(page);
  await page.getByRole("button", { name: "Сохранить и создать ссылки" }).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В." })).toBeVisible();
  expect(state.log).toEqual(["save", "link a", "link b", "link v"]);
  await expect(page.getByText("Тест изменён после создания")).toHaveCount(0);

  // After one more edit the links are old, so they are no longer offered for sending.
  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByLabel("Формулировка").fill("Сколько будет 0 + 5?");
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(page.getByLabel("Текст сообщения")).toHaveCount(0);

  // Nor are they called missing once the edit is saved: their cards warn instead.
  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(page.getByText("Тест изменён после создания этой ссылки")).toHaveCount(3);
  await expect(createMany(page)).toBeEnabled();
  await expect(page.getByText("Без ссылки:")).toHaveCount(0);
  await expect(page.getByLabel("Текст сообщения")).toHaveCount(0);
  await createMany(page).click();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(new RegExp(`\n7А: ${url(4)}\n7Б: ${url(5)}\n7В: ${url(6)}\n`));
});

for (const listFails of [false, true]) test(`the message tells the rules that the links have, not the numbers typed${listFails ? ", even without the list" : ""}`, async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await openShare(page);
  await chooseThree(page);
  await page.getByLabel("Таймер, минут").fill("300");
  await page.getByLabel(dictionaries.ru.testPage.strict).check();
  await page.getByLabel(dictionaries.ru.testPage.questionSeconds).fill("5");
  state.delay = 200;
  await createMany(page).click();
  if (listFails) { await expect.poll(() => state.posts.length).toBe(1); state.listFails = true; }
  await expect(page.getByText("Сообщение со ссылками скопировано.")).toBeVisible();
  const text = await page.getByLabel("Текст сообщения").inputValue();
  expect(text).toContain("Время на выполнение: 240 минут\nНа каждый вопрос: 15 секунд\n");
  expect(await clipboard(page)).toBe(text);
});

test("another class in the list clears the ticks, and the form waits while links are created", async ({ page }) => {
  const state = await openShare(page);
  await chooseThree(page);
  await audience(page).selectOption("b");
  for (const box of await more(page).getByRole("checkbox").all()) await expect(box).not.toBeChecked();
  await expect(page.getByText("Доступ получат только ученики класса «7Б»")).toBeVisible();
  await more(page).getByLabel("7А (24)").check();
  state.delay = 500;
  await createMany(page).click();
  for (const field of [audience(page), more(page).getByLabel("7В (25)"), page.getByLabel("Таймер, минут")]) await expect(field).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б." })).toBeVisible();
  await expect(audience(page)).toBeEnabled();
  expect(state.posts.map(post => post.class_id)).toEqual(["a", "b"]);
});

test("a class that already has the same link keeps it, and a link closed afterwards is missing", async ({ page }) => {
  const state = await openShare(page, { links: [link("have"), link("slow", { class_id: "b", settings: parseSettings({ ...formSettings, timer_minutes: 60 }) })] });
  await chooseThree(page);
  await expect(page.getByText("Такая же ссылка уже есть, второй раз она не создастся: 7А. Уже есть ссылка с другим вариантом или настройками, появится ещё одна: 7Б.")).toBeVisible();
  await createMany(page).click();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(new RegExp(`\n7А: ${link("have").url}\n7Б: ${url(1)}\n7В: ${url(2)}\n`));
  expect(state.posts.map(post => post.class_id)).toEqual(["b", "v"]);
  await card(page, "new1").getByRole("button", { name: "Закрыть" }).click();
  await expect(page.getByText("Без ссылки: 7Б.")).toBeVisible();
  await expect(page.getByLabel("Текст сообщения")).not.toHaveValue(/7Б/);
});

test("when copying is blocked, the message stays on the page", async ({ page }) => {
  await page.addInitScript(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await openShare(page);
  await chooseThree(page);
  await createMany(page).click();
  await expect(page.getByRole("status").filter({ hasText: "Ссылки готовы: 7А, 7Б, 7В. Скопируйте сообщение под кнопкой." })).toBeVisible();
  await expect(page.getByLabel("Текст сообщения")).toHaveValue(/7В: https/);
});

test("one class works as before, even when it already has the same link", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state = await openShare(page, { links: [link("have")] });
  await audience(page).selectOption("a");
  await expect(page.getByText("Доступ получат только ученики класса «7А»")).toBeVisible();
  await expect(page.getByText("уже есть")).toHaveCount(0);
  await page.getByRole("button", { name: "Создать и скопировать ссылку", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `Ссылка создана и скопирована: ${url(1)}` })).toBeVisible();
  expect(await clipboard(page)).toBe(url(1));
  expect(state.posts).toEqual([{ variant_name: "Variant A", class_id: "a", allow_any_student: false, settings: formSettings }]);
  await expect(page.getByLabel("Текст сообщения")).toHaveCount(0);
});

test("nothing new is in the form without a class, with one class or when the others are empty", async ({ page }) => {
  await openShare(page);
  await expect(page.getByLabel("Допущенные ученики")).toBeVisible();
  await expect(more(page)).toHaveCount(0);
  await audience(page).selectOption("g"); // an empty class cannot take a test
  await expect(more(page)).toHaveCount(0);
  await page.unroute("**/api/classes");
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [CLASSES[0], CLASSES[3], CLASSES[4]] } }));
  await page.reload();
  await page.getByRole("button", { name: "Поделиться" }).click();
  await audience(page).selectOption("a");
  await expect(page.getByText("Доступ получат только ученики класса «7А»")).toBeVisible();
  await expect(more(page)).toHaveCount(0);
});

for (const locale of ["kk", "en"] as const) test(`the form and the result read in ${locale}, the message in the language of the test`, async ({ page }) => {
  const m = dictionaries[locale].classLinks;
  await openShare(page, { locale, language: "kazakh", classes: [cls("a", "7А"), cls("b", "Физика үйірмесі 7Б, екінші топ"), cls("v", "7В")] });
  await page.getByLabel(dictionaries[locale].testPage.audience).selectOption("a");
  for (const box of await page.getByRole("group", { name: m.alsoFor }).getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: m.create, exact: true }).click();
  await expect(page.getByLabel(dictionaries[locale].shareMessage.field)).toHaveValue(new RegExp(`^Тест атауы: Дроби\n7А: ${url(1)}\n`));
  await fits(page, 360);
});
