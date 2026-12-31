import { expect, test, type Page } from "@playwright/test";

// The counter on the classroom QR screen against mocked Supabase Auth and API routes (as in teacher-page.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "33333333-3333-4333-8333-333333333333";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const LINK = "44444444-4444-4444-8444-444444444444";
const shot = process.env.COUNTER_SHOTS;
const longTitle = "Суммативное оценивание за раздел «Обыкновенные дроби и действия с ними», 5 класс, второе полугодие, вариант для подготовки к контрольной работе по математике";

type State = {
  /** Students who submitted by the link on the screen, and by the test's other links. */
  students: string[]; others?: string[]; unbound?: string[]; fullLoads?: number; lookup?: "fails" | "hangs"; members: number; title?: string; locale?: string; link?: object;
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
    { id: LINK, token: "t", url: "https://ai-teacher.example.com/s/0123456789abcdef0123456789abcdef", variant_name: "Variant A", class_id: "7A", is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z", ...state.link },
    ...(state.others ? [{ id: "99999999-9999-4999-8999-999999999999", token: "u", url: "https://ai-teacher.example.com/s/other", variant_name: "Variant B", class_id: "7A", is_active: false, settings: {}, created_at: "2026-10-20T10:00:00Z" }] : []),
  ] } }));
  await page.route("**/api/classes", route => {
    state.classCalls++;
    return route.fulfill({ json: { classes: [{ id: "7A", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: Array.from({ length: state.members }, (_, i) => ({ id: `m${i}`, email: `s${i + 1}@school.kz`, student_id: state.unbound?.includes(`s${i + 1}`) ? null : `s${i + 1}`, name: `Фамилия${i + 1}`, created_at: "" })) }] } });
  });
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, async route => {
    const query = new URL(route.request().url()).searchParams;
    const link = query.get("link"), all = [...state.students, ...state.others ?? []];
    if (query.get("all")) {
      state.fullLoads = (state.fullLoads ?? 0) + 1;
      if (state.lookup === "hangs") return;
      if (state.lookup) return route.fulfill({ status: 503, json: { error: "down" } });
      return route.fulfill({ json: { attempts: all.map(id => ({ id: `a-${id}`, link_id: LINK, student_id: id, student_name: `Фамилия-${id}`, student_email: `${id}@school.kz` })) } });
    }
    if (query.get("submitters") !== "true") return route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } });
    state.polls.push(link ?? "any");
    if (state.hold) await state.hold;
    if (state.offline) return route.abort("internetdisconnected");
    return route.fulfill(state.status ? { status: state.status, json: { error: "Teacher sign-in required." } } : { json: { students: link ? state.students : all } }).catch(() => undefined);
  });
  await page.goto(`/tests/${TEST_ID}?tab=share`);
  await page.locator(".tabs button").nth(1).click();
  await page.locator(".list-item button").nth(1).click();
  return page.getByRole("dialog");
}
const counter = (page: Page) => page.locator(".qr-count");
/**
 * One more poll. The wait starts only when the page has dealt with the last answer, which takes real time, so the
 * clock goes in small steps; the lengths of the waits are checked in live-count.test.mjs.
 */
async function nextPoll(page: Page, state: State) {
  const before = state.polls.length;
  await expect.poll(async () => { await page.clock.runFor(500); return state.polls.length; }, { intervals: [20], timeout: 15_000 }).toBe(before + 1);
}
async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("the counter shows distinct students of the class, updates by itself and ends calmly", async ({ page }) => {
  const state = make({ students: [...first(17), "s1", "s2", "removed"] });
  const dialog = await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 17 из 25");
  await expect(counter(page)).toHaveAttribute("role", "status");
  expect(state.polls).toEqual(["any"]);
  await expect(dialog).not.toContainText(/Фамилия|school\.kz/);

  // An unchanged number is not announced again: the text node stays untouched.
  await page.evaluate(() => { new MutationObserver(list => { document.body.dataset.changes = String(Number(document.body.dataset.changes || 0) + list.length); }).observe(document.querySelector(".qr-count")!, { childList: true, characterData: true, subtree: true }); });
  const classCalls = state.classCalls;
  await page.clock.runFor(11_000);
  expect(state.polls).toHaveLength(1); // not more often than every twelve seconds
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
    await nextPoll(page, state);
    await expect(counter(page)).toHaveText("Сдали: 12 из 25");
  });
}

test("two links of one class, or a link replaced in the lesson, count together as in the list of who has not submitted", async ({ page }) => {
  const state = make({ students: first(10), others: ["s11", "s12"], members: 14 });
  await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 12 из 14");
  state.students = first(10).concat("s13");
  await nextPoll(page, state);
  await expect(counter(page)).toHaveText("Сдали: 13 из 14");
  state.others!.push("s14");
  await nextPoll(page, state);
  await expect(counter(page).locator("b")).toHaveText("Сдали: 14 из 14");
  await expect(counter(page).getByText("Все сдали", { exact: true })).toBeVisible();
  expect(state.fullLoads).toBeUndefined();
});

test("a student not tied to the class yet is recognised by email, looked up once", async ({ page }) => {
  const state = make({ students: first(2), others: ["s3", "stranger"], unbound: ["s3", "s4"], members: 4 });
  const dialog = await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 3 из 4");
  await expect(dialog).not.toContainText(/Фамилия|school\.kz/);
  await nextPoll(page, state);
  // The last one is tied to the class by opening its link: nothing is looked up again.
  Object.assign(state, { students: ["s1", "s2", "s4"], unbound: ["s3"] });
  await nextPoll(page, state);
  await expect(counter(page).locator("b")).toHaveText("Сдали: 4 из 4");
  expect(state.fullLoads).toBe(1);
});

for (const lookup of ["fails", "hangs"] as const) {
  test(`the count goes on when the lookup of emails ${lookup}`, async ({ page }) => {
    const state = make({ students: first(2), others: ["s24", "stranger"], unbound: ["s24", "s25"], lookup });
    await openBoard(page, state);
    await expect(counter(page)).toHaveText("Сдали: 2 из 25");
    await expect.poll(() => state.fullLoads).toBe(1);
    // The same students: neither the lookup nor the class list is asked for again.
    const classCalls = state.classCalls;
    for (let i = 0; i < 3; i++) await nextPoll(page, state);
    expect([state.fullLoads, state.classCalls]).toEqual([1, classCalls]);
    state.students = first(21);
    await nextPoll(page, state);
    await expect(counter(page)).toHaveText("Сдали: 21 из 25"); // the whole text: no note either
    await expect.poll(() => state.fullLoads).toBe(2);
    for (let i = 0; i < 3; i++) await nextPoll(page, state);
    await expect(counter(page)).toHaveText("Сдали: 21 из 25");
    expect(state.fullLoads).toBe(2);
    // It works again at the next submission and adds the student who came by the open link.
    state.lookup = undefined;
    state.students = first(22);
    await nextPoll(page, state);
    await expect(counter(page)).toHaveText("Сдали: 23 из 25");
    expect(state.fullLoads).toBe(3);
  });
}

test("a lookup of emails cut short by hiding the screen is made when it is seen again", async ({ page }) => {
  const state = make({ students: first(2), others: ["s24"], unbound: ["s24", "s25"], lookup: "hangs" });
  await openBoard(page, state);
  await expect.poll(() => state.fullLoads).toBe(1);
  await setHidden(page, true);
  state.lookup = undefined;
  await setHidden(page, false);
  await expect(counter(page)).toHaveText("Сдали: 3 из 25");
});

test("a phone on its side scrolls to the whole code under a long title", async ({ page }) => {
  await page.setViewportSize({ width: 915, height: 412 });
  const dialog = await openBoard(page, make({ students: first(17), title: longTitle }));
  await expect(counter(page)).toHaveText("Сдали: 17 из 25");
  if (shot) await page.screenshot({ path: `${shot}/phone-side-top.png` });
  const code = dialog.locator(".qr-code");
  await code.evaluate(node => node.scrollIntoView({ block: "center" }));
  await expect(code).toBeInViewport({ ratio: 1 });
  expect((await code.boundingBox())!.width).toBeGreaterThanOrEqual(210); // 52% of the height, as before the counter
  if (shot) await page.screenshot({ path: `${shot}/phone-side-code.png` });
  await dialog.getByRole("button", { name: "Закрыть" }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("button", { name: "Закрыть" })).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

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
  const state = make({ students: first(6), others: ["s30", "s31"], link: { class_id: null, settings: { allowed_students: [], deadline_at: "2026-01-01T00:00:00.000Z" } } });
  await openBoard(page, state);
  await expect(counter(page)).toHaveText("Сдали: 6"); // two more came by another link
  expect(state.polls).toEqual([LINK]);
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
