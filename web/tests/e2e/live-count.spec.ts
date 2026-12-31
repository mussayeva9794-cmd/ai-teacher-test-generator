import { expect, test, type Page } from "@playwright/test";

// The counter on the classroom QR screen against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "33333333-3333-4333-8333-333333333333";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const shot = process.env.COUNTER_SHOTS;
const longTitle = "Суммативное оценивание за раздел «Обыкновенные дроби и действия с ними», 5 класс, второе полугодие, вариант для подготовки к контрольной работе по математике";

type State = {
  /** Students in the order they submit by the link on the screen. */
  students: string[]; members: number; title?: string; locale?: string; link?: object;
  status?: number; offline?: boolean; hold?: Promise<void>; polls: string[]; classCalls: number;
};
const make = (changes: Partial<State>): State => ({ students: [], members: 25, polls: [], classCalls: 0, ...changes });
const first = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`);

async function openBoard(page: Page, state: State) {
  await page.clock.install();
  await page.context().addCookies([{ name: "mugalim_lang", value: state.locale ?? "ru", url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  const question = { id: "q", type: "multiple_choice", question: "1/2 + 1/2", options: ["1", "2"], correct_answer: "1", explanation: "", skill_tag: "дроби" };
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: teacher.id, title: state.title ?? "Дроби", topic: "", language: "russian", grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title: "", instructions: "", questions: [question] } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [
    { id: "l1", token: "t", url: "https://ai-teacher.example.com/s/0123456789abcdef0123456789abcdef", variant_name: "Variant A", class_id: "7A", is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z", ...state.link },
  ] } }));
  await page.route("**/api/classes", route => {
    state.classCalls++;
    return route.fulfill({ json: { classes: [{ id: "7A", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: Array.from({ length: state.members }, (_, i) => ({ id: `m${i}`, email: `s${i + 1}@school.kz`, student_id: `s${i + 1}`, name: `Фамилия${i + 1}`, created_at: "" })) }] } });
  });
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, async route => {
    const link = new URL(route.request().url()).searchParams.get("link");
    if (!link) return route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } });
    state.polls.push(link);
    if (state.hold) await state.hold;
    if (state.offline) return route.abort("internetdisconnected");
    return route.fulfill(state.status ? { status: state.status, json: { error: "Teacher sign-in required." } } : { json: { students: state.students } }).catch(() => undefined);
  });
  await page.goto(`/tests/${TEST_ID}?tab=share`);
  await page.locator(".tabs button").nth(1).click();
  await page.locator(".list-item button").nth(1).click();
  return page.getByRole("dialog");
}
const counter = (page: Page) => page.locator(".qr-count");
/** One more poll: the clock is moved until the request goes out, then the answer is shown. */
async function nextPoll(page: Page, state: State, wait = 12_100) {
  const before = state.polls.length;
  await page.clock.runFor(wait);
  await expect.poll(() => state.polls.length).toBe(before + 1);
}
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("the counter shows distinct students of this link, updates by itself and ends calmly", async ({ page }) => {
  const state = make({ students: [...first(17), "s1", "s2", "removed"] });
  const dialog = await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 17 из 25");
  await expect(counter(page)).toHaveAttribute("role", "status");
  expect(state.polls).toEqual(["l1"]);
  await expect(dialog).not.toContainText(/Фамилия|school\.kz/);

  // An unchanged number is not announced again: the text node stays untouched.
  await page.evaluate(() => { new MutationObserver(list => { document.body.dataset.changes = String(Number(document.body.dataset.changes || 0) + list.length); }).observe(document.querySelector(".qr-count")!, { childList: true, characterData: true, subtree: true }); });
  const classCalls = state.classCalls;
  await nextPoll(page, state);
  await nextPoll(page, state);
  expect(await page.evaluate(() => document.body.dataset.changes)).toBeUndefined();
  expect(state.classCalls).toBe(classCalls); // the class list is not downloaded again without new submissions

  state.students = first(18);
  await nextPoll(page, state);
  await expect(counter(page)).toHaveText("Сдали: 18 из 25");
  state.students = first(25);
  await nextPoll(page, state);
  await expect(counter(page).locator("b")).toHaveText("Сдали: 25 из 25");
  await expect(counter(page).getByText("Все сдали", { exact: true })).toBeVisible();
  // A student joined the class and another submitted by now: not everyone any more.
  Object.assign(state, { members: 27, students: first(26) });
  await nextPoll(page, state);
  await expect(counter(page)).toHaveText("Сдали: 26 из 27");
});

test("asking stops when the code is closed or hidden and starts at once when it is seen again", async ({ page }) => {
  const state = make({ students: first(3) });
  const dialog = await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 3 из 25");
  await setHidden(page, true);
  await page.clock.runFor(120_000);
  expect(state.polls).toHaveLength(1);
  state.students = first(9);
  await setHidden(page, false);
  await expect(counter(page)).toHaveText("Сдали: 9 из 25");
  expect(state.polls).toHaveLength(2);

  // The page behind is drawn again every ten seconds; the focus stays where the teacher put it.
  const close = dialog.getByRole("button", { name: "Закрыть" });
  await close.focus();
  await nextPoll(page, state);
  await expect(close).toBeFocused();
  await close.click();
  await expect(dialog).toHaveCount(0);
  const asked = state.polls.length;
  await page.clock.runFor(120_000);
  await setHidden(page, false);
  await page.clock.runFor(1000);
  expect(state.polls).toHaveLength(asked);
});

test("a slow answer is waited for, not asked for twice, and given up in the end", async ({ page }) => {
  const state = make({ students: first(4) });
  await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 4 из 25");
  let release = () => {};
  state.hold = new Promise<void>(resolve => { release = resolve; });
  await nextPoll(page, state);
  await page.clock.runFor(15_000);
  expect(state.polls).toHaveLength(2);
  await page.clock.runFor(6_000); // twenty seconds: given up, asked again after the usual wait
  state.hold = undefined;
  state.students = first(5);
  await nextPoll(page, state);
  await expect(counter(page)).toHaveText("Сдали: 5 из 25");
  release();
});

for (const [name, failure] of [["a lost connection", { offline: true }], ["an ended session", { status: 401 }]] as const) {
  test(`${name} keeps the code and the last number, says so quietly and asks less often`, async ({ page }) => {
    const state = make({ students: first(11) });
    const dialog = await openBoard(page, state);
    await expect(counter(page)).toHaveText("Сдали: 11 из 25");
    Object.assign(state, failure);
    await nextPoll(page, state);
    const note = page.getByText("Сейчас не удаётся обновить число. Оно может быть устаревшим.");
    await page.clock.runFor(500);
    await expect(note).toHaveCount(0); // one failure is not worth a word
    await nextPoll(page, state);
    await expect(note).toBeVisible();
    await expect(counter(page).locator("b")).toHaveText("Сдали: 11 из 25");
    await expect(dialog.locator(".qr-code svg")).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/tests/${TEST_ID}`));
    const asked = state.polls.length;
    await page.clock.runFor(20_000);
    expect(state.polls).toHaveLength(asked);
    Object.assign(state, { offline: false, status: 0, students: first(12) });
    await nextPoll(page, state, 5_000);
    await expect(counter(page)).toHaveText("Сдали: 12 из 25");
  });
}

test("without any answer the code still works and no number is made up", async ({ page }) => {
  const state = make({ status: 503 });
  const dialog = await openBoard(page, state);
  await expect(dialog.locator(".qr-code svg")).toBeVisible();
  await expect.poll(() => state.polls.length).toBe(1);
  await page.clock.runFor(500);
  await nextPoll(page, state);
  await expect(page.getByText("Сейчас не удаётся обновить число.")).toBeVisible();
  await expect(counter(page).locator("b")).toHaveText("Сдали: —");
});

test("a link without a class shows only the number, with an email list its size; an expired link counts too", async ({ page }) => {
  const state = make({ students: first(6), link: { class_id: null, settings: { allowed_students: [], deadline_at: "2026-01-01T00:00:00.000Z" } } });
  await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 6");
  const classCalls = state.classCalls;
  await nextPoll(page, state);
  expect(state.classCalls).toBe(classCalls);
  state.link = { class_id: null, settings: { allowed_students: first(8).map(id => `${id}@school.kz`) } };
  await page.reload();
  await page.locator(".tabs button").nth(1).click();
  await page.getByRole("button", { name: "QR для доски" }).click();
  await expect(counter(page)).toHaveText("Сдали: 6 из 8");
});

test("the screen shows the saved title, as students see it", async ({ page }) => {
  const dialog = await openBoard(page, make({}));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Вопросы" }).click();
  await page.getByLabel("Название теста").fill("Черновик");
  await page.getByRole("button", { name: "Поделиться" }).click();
  await page.getByRole("button", { name: "QR для доски" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Дроби");
});

for (const [width, height, smallest] of [[360, 740, 260], [1280, 720, 440], [1920, 1080, 700]] as const) {
  for (const locale of ["ru", "kk", "en"]) {
    test(`everything fits ${width}x${height} in ${locale} with a long title, and the code stays large`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const state = make({ students: first(100), members: 100, title: longTitle, locale });
      const dialog = await openBoard(page, state);
      await expect(counter(page).locator("b")).toContainText("100");
      if (shot) await page.screenshot({ path: `${shot}/all-${locale}-${width}.png` });
      state.status = 503;
      await nextPoll(page, state);
      await page.clock.runFor(500);
      await nextPoll(page, state);
      await expect(counter(page).locator("small")).toBeVisible(); // the longest the screen gets
      const code = (await dialog.locator(".qr-code").boundingBox())!;
      expect(Math.min(code.width, code.height)).toBeGreaterThanOrEqual(smallest);
      expect(Math.abs(code.width - code.height)).toBeLessThan(2);
      expect(await dialog.evaluate(node => [node, ...node.querySelectorAll(".qr-card, .qr-card > *, .qr-count *")].every(part => part.scrollWidth <= part.clientWidth || !part.clientWidth))).toBe(true);
      if (width > 900) expect(await dialog.evaluate(node => node.scrollHeight <= node.clientHeight)).toBe(true);
      if (shot) await page.screenshot({ path: `${shot}/stale-${locale}-${width}.png` });
    });
  }
}
