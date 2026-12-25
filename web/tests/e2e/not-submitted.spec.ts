import { expect, test, type Page } from "@playwright/test";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
const TEST_ID = "33333333-3333-4333-8333-333333333333";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const variant = { title: "Дроби", instructions: "", questions: [{ id: "q1", type: "short_answer", question: "1/2 + 1/2?", correct_answer: "1", explanation: "", skill_tag: "дроби" }] };
const attempt = (n: number) => ({ id: `a${n}`, link_id: "l1", student_id: `s${n}`, student_name: `Ученик ${n}`, student_email: `s${n}@${n === 60 ? "mail" : "school"}.kz`, variant_name: "Variant A", percentage: 100, answers: {}, result: { per_question: [] }, submitted_at: "2026-10-24T09:30:00Z" });
const members = Array.from({ length: 60 }, (_, i) => ({ id: `m${i + 1}`, email: `s${i + 1}@school.kz`, student_id: i < 59 ? `s${i + 1}` : null, name: i < 59 ? `Ученик ${i + 1}` : null }));

/** `state.done` students have submitted; the journal is paged by 50 like the real one. */
async function openResults(page: Page, state: { done: number; classesFail?: boolean; allFail?: boolean; refreshFail?: boolean }) {
  const calls = { classes: 0, all: 0, share: 0 };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Дроби", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": variant } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => calls.share++ && state.refreshFail ? route.fulfill({ status: 503, json: { error: "down" } }) : route.fulfill({ json: { links: [{ id: "l1", token: "t", url: "https://example.test/s/t", variant_name: "Variant A", class_id: "c1", is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z" }] } }));
  await page.route("**/api/classes", route => { calls.classes++; return state.classesFail ? route.fulfill({ status: 503, json: { error: "down" } }) : route.fulfill({ json: { classes: [{ id: "c1", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: members.map(member => state.done === 60 ? { ...member, student_id: member.id.replace("m", "s") } : member) }] } }); });
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, route => {
    const everyone = Array.from({ length: state.done }, (_, i) => attempt(state.done - i));
    const all = route.request().url().includes("all=true");
    if (all && ++calls.all && state.allFail) return route.fulfill({ status: 503, json: { error: "down" } });
    return route.fulfill({ json: { attempts: all ? everyone : everyone.slice(0, 50), summary: { count: state.done, graded_count: state.done, pending_review: 0, average: 100 }, page: 0, page_size: 50, total_pages: Math.ceil(state.done / 50), has_more: false } });
  });
  await page.goto(`/tests/${TEST_ID}`);
  await expect.poll(() => calls.classes).toBe(1);
  await page.getByRole("button", { name: "Результаты" }).click();
  return calls;
}
const block = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Кто ещё не сдал" }) });
test("lists who has not submitted, copies the names and follows the results", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.clock.install();
  const state = { done: 57 };
  const calls = await openResults(page, state);
  await expect(block(page).getByText("Не сдали: 3 из 60")).toBeVisible();
  await expect(block(page).getByRole("listitem")).toHaveText(["s60@school.kz", "Ученик 58", "Ученик 59"]);
  await block(page).getByRole("button", { name: "Скопировать список: 7А" }).click();
  await expect(block(page).getByRole("status")).toHaveText("Список скопирован.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("s60@school.kz\nУченик 58\nУченик 59");
  // The usual 10-second refresh updates the block without loading classes or every attempt again.
  const before = { ...calls };
  state.done = 58;
  await page.clock.runFor(10_500);
  await expect(block(page).getByText("Не сдали: 2 из 60")).toBeVisible();
  await expect(block(page).getByRole("status")).toHaveText("");
  expect(calls).toEqual(before);
  // The last student signs in for the first time with a Google email unlike the account's: the roster is loaded once more.
  state.done = 60;
  await page.clock.runFor(10_500);
  await expect(block(page).getByText("Сдали все ученики класса.")).toBeVisible();
  await page.clock.runFor(20_500);
  expect(calls.classes).toBe(before.classes + 1);
  // Further journal pages cannot show who is new, so nothing is claimed there.
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(block(page)).toHaveCount(0);
});
test("a long list is folded on a phone and never scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openResults(page, { done: 0 });
  await expect(block(page).getByRole("listitem")).toHaveCount(8);
  await block(page).getByRole("button", { name: "Показать всех: 60" }).click();
  await expect(block(page).getByRole("listitem")).toHaveCount(60);
  expect(await block(page).evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(0);
});

for (const [what, state] of [["classes", { done: 1, classesFail: true }], ["the full list of attempts", { done: 57, allFail: true }], ["the tab's own refresh", { done: 1, refreshFail: true }]] as const) {
  test(`nothing is claimed when ${what} cannot be loaded; the results still work`, async ({ page }) => {
    await page.clock.install();
    const calls = await openResults(page, state);
    await expect.poll(() => "allFail" in state ? calls.all : calls.share).toBeGreaterThan("allFail" in state ? 0 : 1);
    await expect(page.locator("details").first()).toBeVisible();
    await expect(block(page)).toHaveCount(0);
    await page.clock.runFor(30_500);
    // The next poll recovers from a failed refresh; an expensive full load is not repeated for the same count.
    await expect(block(page)).toHaveCount("refreshFail" in state ? 1 : 0);
    await expect(page.locator(".error")).toHaveCount(0);
    expect(calls.all).toBe("allFail" in state ? 1 : 0);
  });
}
