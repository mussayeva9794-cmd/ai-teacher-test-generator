import { expect, test, type Page } from "@playwright/test";

// The Share tab against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const settings = { allowed_students: [], deadline_at: "2099-12-28T13:00:00.000Z", timer_minutes: 40, strict_mode: true, leave_limit: 2 };
const link = (id: string, changes = {}) => ({ id, token: id, url: `https://example.com/s/${id}-0123456789abcdef0123456789abcdef`, variant_name: "Variant A", class_id: "c1", is_active: true, settings, created_at: "2026-10-20T10:00:00Z", ...changes });
const links = [link("open"), link("closed", { is_active: false }), link("past", { settings: { ...settings, deadline_at: "2026-01-01T00:00:00.000Z" } })];

async function openShareTab(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  const question = { id: "q", type: "multiple_choice", question: "1/2 + 1/2", options: ["1", "2"], correct_answer: "1", explanation: "", skill_tag: "дроби" };
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: "Бөлшектер", topic: "", language: "kazakh", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "", instructions: "", questions: [question] } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}`);
  await page.getByRole("button", { name: "Поделиться" }).click();
}

test("a teacher edits the ready message, copies it and sends it to WhatsApp", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openShareTab(page, 1280);
  // Students still see the saved title, so an unsaved one must not get into the message.
  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByLabel("Название теста").fill("Черновик");
  await page.getByRole("button", { name: "Поделиться" }).click();
  // Only the open link before its deadline has the button.
  const toggle = page.getByRole("button", { name: "Сообщение для учеников" });
  await expect(toggle).toHaveCount(1);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");

  // The interface is Russian, the test is Kazakh.
  const field = page.getByLabel("Текст сообщения");
  await expect(field).toHaveValue(new RegExp(`^Тест атауы: Бөлшектер\n${links[0].url}\nСоңғы мерзім: 28 желтоқсан, 18:00\nОрындау уақыты: 40 минут\n`));
  const edited = "7 «А»: тест & дроби? 100%\nУдачи";
  await field.fill(edited);
  const whatsapp = page.getByRole("link", { name: "Отправить в WhatsApp" });
  await expect(whatsapp).toHaveAttribute("href", `https://wa.me/?text=${encodeURIComponent(edited)}`);
  await expect(whatsapp).toHaveAttribute("rel", "noopener noreferrer");
  await page.getByRole("button", { name: "Скопировать", exact: true }).click();
  await expect(page.getByText("Сообщение скопировано.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(edited);

  await toggle.click();
  await expect(field).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

for (const width of [320, 390]) {
  test(`the message panel fits a ${width}px phone and explains a failed copy`, async ({ page }) => {
    await page.addInitScript(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
    await openShareTab(page, width);
    await page.getByRole("button", { name: "Сообщение для учеников" }).click();
    const field = page.getByLabel("Текст сообщения");
    expect(await field.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    await page.getByRole("button", { name: "Скопировать", exact: true }).click();
    await expect(page.getByText("Выделите текст и скопируйте его вручную")).toBeVisible();
    await expect(field).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
