import { expect, test, type Page } from "@playwright/test";

// The Kazakh letter keys under typed answers on the student page, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const user = {
  id: "student-1", aud: "authenticated", role: "authenticated", email: "student@example.com",
  app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик Тестов" }, created_at: "2026-10-01T00:00:00Z",
};
const short = { id: "q1", type: "short_answer", question: "Отан деген не?", skill_tag: "тіл" };
const essay = { id: "q2", type: "essay", question: "Менің жазым", skill_tag: "Эссе", min_words: 50, criteria: [{ name: "Мазмұны", points: 4 }] };
const choice = { id: "q3", type: "multiple_choice", question: "2 + 2 қанша?", options: ["3", "4"], skill_tag: "сан" };
const number = { id: "q4", type: "problem", answer_kind: "number", question: "Жолды табыңыз", skill_tag: "сан" };

type Options = { language?: string; questions?: object[]; strict?: boolean; answers?: Record<string, string>; questionSeconds?: number };

async function openTest(page: Page, { language = "kazakh", questions = [short], strict = false, answers = {}, questionSeconds = 0 }: Options = {}) {
  const drafts: string[] = [], events: string[] = [];
  const now = () => new Date().toISOString();
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route(url => url.pathname === "/api/share/kazakh-token", route => route.fulfill({ json: {
    submitted: false, title: "Бақылау", topic: "Қайталау", language, variant_name: "Variant A",
    variant: { instructions: "", questions }, answers, closes_at: null, saved_at: now(), expired: false, server_now: now(),
    settings: { one_question_at_a_time: strict, reveal_score: false, strict_mode: strict, leave_limit: 0, question_seconds: questionSeconds },
    ...(strict ? { question_count: questions.length, student_label: "Ученик Тестов", integrity: { leaves: 0, locked: false },
      strict_progress: { current_index: 0, question_started_at: now(), finished: false } } : {}),
  } }));
  await page.route("**/api/share/kazakh-token/draft", async route => { drafts.push(JSON.stringify(route.request().postDataJSON())); await route.fulfill({ json: { saved_at: now() } }); });
  await page.route("**/api/share/kazakh-token/events", async route => { events.push(route.request().postDataJSON().kind); await route.fulfill({ json: { leaves: 0, locked: false, server_now: now() } }); });
  await page.route("**/api/share/kazakh-token/next", route => route.fulfill({ json: { ready: false } }));
  await page.goto("/s/kazakh-token");
  await expect(page.getByRole("heading", { name: "Бақылау" })).toBeVisible();
  return { drafts, events };
}
const row = (page: Page) => page.getByRole("toolbar", { name: "Казахские буквы" });
const key = (page: Page, letter: string) => row(page).getByRole("button", { name: `Буква ${letter}`, exact: true });

test("a letter goes to the cursor or over the selection and is saved like typed text", async ({ page }) => {
  const { drafts } = await openTest(page);
  const field = page.getByLabel("Ваш ответ");
  await expect(row(page).getByRole("button")).toHaveText(["ә", "ғ", "қ", "ң", "ө", "ұ", "ү", "һ", "і", "Аа"]);

  await field.fill("ала");
  await field.press("Home");
  await key(page, "қ").click();
  await expect(field).toHaveValue("қала");
  await expect(field).toBeFocused();
  // The cursor stays right after the letter, so typing goes on from there.
  await page.keyboard.type("ы");
  await expect(field).toHaveValue("қыала");
  await page.keyboard.press("Shift+ArrowRight");
  await key(page, "ң").click();
  await expect(field).toHaveValue("қыңла");
  await expect.poll(() => drafts.at(-1)).toBe(JSON.stringify({ answers: { q1: "қыңла" } }));
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field).toHaveValue("қыала");
});

test("the first letter of an unused field goes to the end, and a capital lasts for one letter", async ({ page }) => {
  await openTest(page, { answers: { q1: "Менің " } });
  const field = page.getByLabel("Ваш ответ");
  const shift = row(page).getByRole("button", { name: "Заглавная буква" });
  await shift.click();
  await expect(shift).toHaveAttribute("aria-pressed", "true");
  await key(page, "Қ").click();
  await expect(shift).toHaveAttribute("aria-pressed", "false");
  await key(page, "ұ").click();
  await expect(field).toHaveValue("Менің Құ");
});

test("the row is one Tab stop with arrow keys inside", async ({ page }) => {
  await openTest(page);
  const field = page.getByLabel("Ваш ответ");
  await field.focus();
  await page.keyboard.press("Tab");
  await expect(key(page, "ә")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("ғ");
  // Back in the row at the key used last; from any key one Shift+Tab returns to the field and one Tab leaves.
  await page.keyboard.press("Tab");
  await expect(key(page, "ғ")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+Tab");
  await expect(field).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(key(page, "ң")).toBeFocused();
  for (let i = 0; i < 7; i += 1) await page.keyboard.press("ArrowRight");
  await expect(row(page).getByRole("button", { name: "Аа: Заглавная буква", exact: true })).toBeFocused();
  await expect(row(page).locator('[tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect(row(page).locator(":focus")).toHaveCount(0);
});

test("only typed answers get the row", async ({ page }) => {
  await openTest(page, { questions: [short, choice, number, essay] });
  await expect(page.locator(".student-card")).toHaveCount(4);
  await expect(row(page)).toHaveCount(2);
});

test("a full essay takes no more letters", async ({ page }) => {
  await openTest(page, { questions: [essay] });
  const field = page.getByLabel("Ваш текст");
  const limit = Number(await field.getAttribute("maxlength"));
  await field.fill("а".repeat(limit - 1));
  await key(page, "ә").click();
  await key(page, "ө").click();
  expect((await field.inputValue()).slice(-2)).toBe("аә");
  expect(await field.inputValue()).toHaveLength(limit);
});

test("Russian and English tests have no row", async ({ page }) => {
  for (const language of ["russian", "english"]) {
    await openTest(page, { language, questions: [{ ...short, question: "Столица Казахстана? Кто такой Құнанбайұлы?" }] });
    await expect(page.getByLabel("Ваш ответ")).toBeVisible();
    await expect(row(page)).toHaveCount(0);
  }
});

test("in strict mode the letters are saved and nothing is recorded", async ({ page }) => {
  const { drafts, events } = await openTest(page, { strict: true });
  await expect(page.getByText("Строгий режим.")).toBeVisible();
  for (const letter of ["ә", "ғ", "қ", "ң", "ө", "ұ", "ү", "һ", "і"]) await key(page, letter).click();
  await expect(page.getByLabel("Ваш ответ")).toHaveValue("әғқңөұүһі");
  await expect.poll(() => drafts.at(-1)).toBe(JSON.stringify({ question_id: "q1", answer: "әғқңөұүһі" }));
  expect(events).toEqual([]);
});

for (const strict of [false, true]) test(`a word still open in a phone keyboard is kept (${strict ? "strict" : "usual"} mode)`, async ({ page }) => {
  const { drafts, events } = await openTest(page, { strict, answers: { q1: "Мен үй" } });
  const field = page.getByLabel("Ваш ответ");
  const ime = await page.context().newCDPSession(page);
  const compose = (text: string) => ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  // The cursor is inside the text, so a cursor lost on the way would show.
  await field.evaluate((element: HTMLTextAreaElement) => {
    element.focus(); element.setSelectionRange(4, 4);
    const log: string[] = (window as unknown as { log: string[] }).log = [];
    for (const name of ["compositionstart", "compositionend", "blur", "focus", "input"]) {
      element.addEventListener(name, event => log.push(name === "input" ? (event as InputEvent).inputType : name));
    }
  });
  await compose("са"); await compose("сал");
  await key(page, "ә").click();
  await expect(field).toHaveValue("Мен саләүй");
  await expect(field).toBeFocused();
  const log = await page.evaluate(() => (window as unknown as { log: string[] }).log);
  expect(log.filter(name => name !== "insertCompositionText")).toEqual(["compositionstart", "compositionend", "blur", "focus", "insertText"]);
  await compose("м"); await compose("ме");
  await expect(field).toHaveValue("Мен саләмеүй");
  await ime.send("Input.insertText", { text: "мет " });
  await expect(field).toHaveValue("Мен саләмет үй");
  await expect.poll(() => drafts.at(-1)).toBe(JSON.stringify(strict ? { question_id: "q1", answer: "Мен саләмет үй" } : { answers: { q1: "Мен саләмет үй" } }));
  expect(events).toEqual([]);
});

test("the row is disabled together with the field", async ({ page }) => {
  await openTest(page, { strict: true, questionSeconds: 1 });
  await expect(page.getByLabel("Ваш ответ")).toBeDisabled();
  await expect(key(page, "ә")).toBeDisabled();
});

test("without insertText support the letter still reaches the answer", async ({ page }) => {
  await page.addInitScript(() => { Document.prototype.execCommand = () => false; });
  const { drafts } = await openTest(page);
  const field = page.getByLabel("Ваш ответ");
  await field.fill("ала");
  await field.press("Home");
  await key(page, "қ").click();
  await page.keyboard.type("ы");
  await expect(field).toHaveValue("қыала");
  await expect.poll(() => drafts.at(-1)).toBe(JSON.stringify({ answers: { q1: "қыала" } }));
});

test.describe("on a narrow phone", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  test("all keys fit and are easy to hit", async ({ page }) => {
    await openTest(page, { questions: [short, essay] });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const keys = row(page).first().getByRole("button");
    await expect(keys).toHaveCount(10);
    for (const box of await keys.evaluateAll(all => all.map(one => { const { left, right, width, height } = one.getBoundingClientRect(); return { left, right, width, height }; }))) {
      expect(box.height).toBeGreaterThanOrEqual(40);
      expect(box.width).toBeGreaterThanOrEqual(40);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(360);
    }
    const field = page.getByLabel("Ваш ответ");
    await field.tap();
    await row(page).first().getByRole("button", { name: "Буква ү" }).tap();
    await expect(field).toHaveValue("ү");
    await expect(field).toBeFocused();
  });
});
