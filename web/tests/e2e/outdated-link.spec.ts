import { expect, test, type Page } from "@playwright/test";
import { outdatedQuestions } from "../../lib/outdated-link";
import type { TestVariant } from "../../lib/types";

// Links made before the test was edited, against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const question = (id: string, text: string) => ({ id, type: "multiple_choice" as const, question: text, options: ["4", "5"], correct_answer: "5", explanation: "", skill_tag: "счёт" });
const variant: TestVariant = { title: "Счёт", instructions: "", questions: [question("q1", "Сколько будет 2 + 2?"), question("q2", "Сколько будет 2 + 3?")] };
const settings = { allowed_students: [], deadline_at: "2099-12-28T13:00:00.000Z", timer_minutes: 25, one_question_at_a_time: true, randomize: false, reveal_score: true, reveal_answers: true, strict_mode: true, leave_limit: 1, question_seconds: 45, require_fullscreen: false };
type Link = { id: string; token: string; url: string; variant_name: string; class_id: string | null; is_active: boolean; created_at: string; settings: typeof settings };
const link = (id: string, extra: Partial<Link> = {}): Link => ({ id, token: id, url: `https://example.com/s/${id}-0123456789abcdef0123456789abcdef`, variant_name: "Variant B", class_id: "c1", is_active: true, created_at: "2026-10-20T10:00:00Z", settings, ...extra });

async function openTest(page: Page, links: Link[], { width = 390, locale = "ru" } = {}) {
  const variants = Object.fromEntries(["A", "B", "C", "D"].map(name => [`Variant ${name}`, variant]));
  const state = { stored: { id: TEST_ID, owner_id: teacher.id, title: "Счёт", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants }, links: links.map(row => ({ row, given: variant })), posts: [] as Record<string, unknown>[], patches: [] as unknown[], listFails: false };
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => {
    if (route.request().method() === "PATCH") state.stored = { ...state.stored, ...route.request().postDataJSON() };
    return route.fulfill({ json: { test: state.stored } });
  });
  // As the real route: a link keeps the questions of its moment, the list tells how many differ now.
  await page.route(`**/api/tests/${TEST_ID}/share`, route => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      state.posts.push(body);
      const row = link(`new${state.posts.length}`, { variant_name: body.variant_name, class_id: body.class_id, settings: body.settings });
      state.links.unshift({ row, given: state.stored.variants[body.variant_name] });
      return route.fulfill({ json: { token: row.token, url: row.url } });
    }
    if (state.listFails) return route.fulfill({ status: 503, json: { error: "Could not load links." } });
    return route.fulfill({ json: { links: state.links.map(({ row, given }) => ({ ...row, outdated: row.is_active ? outdatedQuestions(given, state.stored.variants[row.variant_name], row.settings) : null })) } });
  });
  await page.route("**/api/links/*", route => {
    const id = route.request().url().split("/").pop();
    state.patches.push([id, route.request().postDataJSON()]);
    for (const item of state.links) if (item.row.id === id) item.row = { ...item.row, ...route.request().postDataJSON() };
    return route.fulfill({ json: { link: {} } });
  });
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [{ id: "c1", name: "5 А", is_active: true, created_at: "", web_class_members: [] }, { id: "c2", name: "4 А", is_active: false, created_at: "", web_class_members: [] }] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  return state;
}
const card = (page: Page, id: string) => page.locator(".list-item", { hasText: `/s/${id}-` });
const warning = /Тест изменён после создания этой ссылки/;
const fixQuestion = async (page: Page) => {
  await page.getByRole("button", { name: "Вариант B" }).click();
  await page.getByLabel("Формулировка").first().fill("Сколько будет 1 + 4?");
};
const save = async (page: Page) => page.getByRole("button", { name: "Сохранить", exact: true }).click();

for (const width of [360, 1280]) test(`after an edit the old link warns and is replaced with the same settings at ${width}px`, async ({ page }) => {
  const state = await openTest(page, [link("old"), link("other", { variant_name: "Variant A" })], { width });
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(card(page, "old")).toBeVisible();
  await expect(page.getByText(warning)).toHaveCount(0);

  await page.getByRole("button", { name: "Вопросы" }).click();
  await fixQuestion(page);
  await save(page);
  await expect(page.getByRole("status").filter({ hasText: "Ссылки, созданные раньше, открывают старую версию теста" })).toBeVisible();
  await page.getByRole("button", { name: "Поделиться" }).click();
  // The form stands on variant A: the new link takes the variant of the old one.
  await page.getByRole("button", { name: "Вариант A" }).click();
  await expect(card(page, "old")).toContainText("Кто откроет её, получит старую версию: отличается 1 вопрос.");
  await expect(card(page, "old")).toContainText("Уже сданные работы и оценки не изменятся.");
  await expect(card(page, "other").getByText(warning)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

  const renew = card(page, "old").getByRole("button", { name: "Новая ссылка с теми же настройками" });
  await expect(renew).toHaveAccessibleDescription(warning);
  await renew.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "/s/new1-" })).toBeVisible();
  expect(state.posts).toEqual([{ variant_name: "Variant B", class_id: "c1", allow_any_student: false, settings }]);
  await expect(card(page, "new1")).toBeVisible();
  await expect(card(page, "new1").getByText(warning)).toHaveCount(0);

  // The old link is closed only by the teacher.
  expect(state.patches).toEqual([]);
  await expect(card(page, "old").getByText(warning)).toBeVisible();
  await card(page, "old").getByRole("button", { name: "Закрыть" }).click();
  await expect(card(page, "old").getByText(warning)).toHaveCount(0);
  expect(state.patches).toEqual([["old", { is_active: false }]]);
});

test("an open link is made again only after the teacher agrees, and unsaved edits are saved first", async ({ page }) => {
  const state = await openTest(page, [link("old", { class_id: null })]);
  await fixQuestion(page);
  await save(page);
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await page.getByLabel("Формулировка").nth(1).fill("Сколько будет 0 + 5?");
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(card(page, "old")).toContainText("Есть несохранённые изменения.");
  const renew = card(page, "old").getByRole("button", { name: "Новая ссылка с теми же настройками" });
  page.once("dialog", dialog => void dialog.dismiss());
  await renew.click();
  expect(state.posts).toEqual([]);
  page.once("dialog", dialog => void dialog.accept());
  await renew.click();
  await expect(card(page, "new1")).toBeVisible();
  expect(state.posts).toMatchObject([{ class_id: null, allow_any_student: true }]);
  await expect(card(page, "new1").getByText(warning)).toHaveCount(0);
  await expect(card(page, "old")).toContainText("отличаются 2 вопроса");
});

test("links that no student can open have no warning", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-20T10:00:00Z") });
  await openTest(page, [link("old"), link("closed", { is_active: false }), link("hidden", { class_id: "c2" }), link("soon", { settings: { ...settings, deadline_at: "2026-10-20T10:30:00.000Z" } })]);
  await fixQuestion(page);
  await save(page);
  await page.getByRole("button", { name: "Поделиться" }).click();
  for (const [id, count] of [["old", 1], ["closed", 0], ["hidden", 0], ["soon", 1]] as const) await expect(card(page, id).getByText(warning)).toHaveCount(count);
  await page.clock.fastForward("40:00");
  await expect(card(page, "soon").getByText(warning)).toHaveCount(0);
  await expect(card(page, "old").getByText(warning)).toHaveCount(1);
});

test("edits are reported as saved even when the links cannot be checked", async ({ page }) => {
  const state = await openTest(page, [link("old")]);
  await fixQuestion(page);
  state.listFails = true;
  await save(page);
  await expect(page.getByRole("status").filter({ hasText: /^Изменения сохранены\.$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toBeDisabled();
});

test("after saving, a link of an archived class is not called old", async ({ page }) => {
  await openTest(page, [link("hidden", { class_id: "c2" })]);
  await fixQuestion(page);
  await save(page);
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /^Изменения сохранены\.$/ })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByText("Ссылки, созданные раньше")).toHaveCount(0);
});
