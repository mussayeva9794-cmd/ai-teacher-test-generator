import { expect, test, type Page } from "@playwright/test";

// Drives the real teacher test page against mocked Supabase Auth and API
// routes (same placeholder build as strict-mode.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const teacher = {
  id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com",
  app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z",
};
const variant = (letter: string) => ({
  title: "Дроби", instructions: "Отвечайте сами.",
  questions: [{ id: `q-${letter}`, type: "multiple_choice", question: `Вопрос ${letter}`, options: ["1/2", "1/3"], correct_answer: "1/2", explanation: "", skill_tag: "дроби" }],
});
const testRow = {
  id: TEST_ID, owner_id: teacher.id, title: "Контрольная по дробям", topic: "Контрольная по дробям", language: "russian",
  grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z",
  variants: { "Variant A": variant("A"), "Variant B": variant("B"), "Variant C": variant("C"), "Variant D": variant("D") },
};

async function openTeacherTest(page: Page) {
  const saves: unknown[] = [];
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, async route => {
    if (route.request().method() === "PATCH") { saves.push(route.request().postDataJSON()); return route.fulfill({ json: { test: { id: TEST_ID, status: "published" } } }); }
    return route.fulfill({ json: { test: testRow } });
  });
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts**`, route => route.fulfill({ json: {
    attempts: [{
      id: "att-1", link_id: "l1", student_id: "s1", student_name: "Айгерим Нурланова", student_email: "aigerim.n@school.kz", variant_name: "Variant A", percentage: 100,
      answers: { "q-A": "1/2" }, submitted_at: "2026-10-24T09:30:00Z",
      result: { per_question: [{ id: "q-A", skill_tag: "дроби", score: 1 }] },
      integrity: { leaves: 2, pastes: 1, copies: 0, auto_submitted: false, away_seconds: 12, question_seconds: { "q-A": 40 } },
    }],
    summary: { count: 1, graded_count: 1, pending_review: 0, average: 100 }, page: 0, page_size: 50, total_pages: 1, has_more: false,
  } }));
  await page.goto(`/tests/${TEST_ID}`);
  await expect(page.getByRole("heading", { name: "Контрольная по дробям" })).toBeVisible();
  return saves;
}

test("labels are in Russian and the topic is not repeated", async ({ page }) => {
  await openTeacherTest(page);
  await expect(page.getByRole("button", { name: "Вариант A" })).toBeVisible();
  await expect(page.getByText("Variant A")).toHaveCount(0);
  await expect(page.getByText("Русский")).toBeVisible();
  await expect(page.getByText("russian")).toHaveCount(0);
  await expect(page.getByText("Контрольная по дробям ·")).toHaveCount(0);
  await page.getByRole("button", { name: "Поделиться" }).click();
  await expect(page.getByText(/Vercel/)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Меню учителя" }).getByRole("link", { name: "Тесты" })).toHaveAttribute("aria-current", "page");
});

test("unsaved edits are flagged, survive a results refresh, guard leaving and save", async ({ page }) => {
  const saves = await openTeacherTest(page);
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить" })).toBeDisabled();

  await page.getByLabel("Формулировка").fill("Какая дробь больше?");
  await expect(page.getByText("Есть несохранённые изменения")).toBeVisible();

  // Refreshing results reloads the test from the server; the edit must stay.
  await page.getByRole("button", { name: "Результаты" }).click();
  await page.getByRole("button", { name: "Обновить" }).click();
  await page.getByRole("button", { name: "Вопросы" }).click();
  await expect(page.getByLabel("Формулировка")).toHaveValue("Какая дробь больше?");

  let asked = "";
  page.once("dialog", dialog => { asked = dialog.message(); void dialog.dismiss(); });
  await page.getByRole("navigation", { name: "Меню учителя" }).getByRole("link", { name: "Классы" }).click();
  expect(asked).toContain("несохранённые изменения");
  await expect(page).toHaveURL(new RegExp(`/tests/${TEST_ID}$`));

  // The save bar stays reachable after scrolling.
  await page.mouse.wheel(0, 2000);
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
  expect(JSON.stringify(saves[0])).toContain("Какая дробь больше?");
});

test("on a phone each result is one row that opens its details", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTeacherTest(page);
  await page.getByRole("button", { name: "Результаты" }).click();
  const row = page.locator(".result-row").first();
  await expect(row.locator("summary")).toContainText("Айгерим Нурланова");
  await expect(row.locator(".student-email")).toHaveText("aigerim.n@school.kz");
  await expect(row.locator("summary")).toContainText("уходов: 2 (12 с)");
  await expect(page.getByText("Ответ: 1/2")).toBeHidden();
  await row.locator("summary").click();
  await expect(page.getByText("Ответ: 1/2")).toBeVisible();
  await expect(page.getByText("40 с на вопрос")).toBeVisible();
  const box = await row.locator("summary").boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
});

test("the Kazakh teacher menu also fits a 320px phone", async ({ page, context }) => {
  await context.addCookies([{ name: "mugalim_lang", value: "kk", domain: "127.0.0.1", path: "/" }]);
  await page.setViewportSize({ width: 320, height: 700 });
  await openTeacherTest(page);
  const nav = await page.getByRole("navigation", { name: "Мұғалім мәзірі" }).boundingBox();
  expect(nav!.height).toBeLessThan(48);
  await expect(page.getByRole("button", { name: "Нәтижелер" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

for (const [locale, menu, first] of [["kk", "Мұғалім мәзірі", "Тесттер"], ["en", "Teacher menu", "Tests"], ["ru", "Меню учителя", "Тесты"]]) {
  test(`the first teacher menu item is never cut off at 375px (${locale})`, async ({ page, context }) => {
    await context.addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
    await page.setViewportSize({ width: 375, height: 700 });
    await openTeacherTest(page);
    const nav = (await page.getByRole("navigation", { name: menu }).boundingBox())!;
    const item = (await page.getByRole("navigation", { name: menu }).getByRole("link", { name: first }).boundingBox())!;
    expect(item.x).toBeGreaterThanOrEqual(nav.x - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}

for (const width of [390, 360, 320]) {
  test(`the teacher menu fits on one line without sideways scrolling at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await openTeacherTest(page);
    const nav = await page.getByRole("navigation", { name: "Меню учителя" }).boundingBox();
    expect(nav!.height).toBeLessThan(48);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test("the results summary opens on a phone, is copied without names and explains failures", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 360, height: 780 });
  await openTeacherTest(page);
  const work = (percentage: number | null, score: number) => ({ id: `a${percentage}`, student_name: "Айгерим", variant_name: "Variant A", percentage, answers: {}, submitted_at: "2026-10-24T09:30:00Z", result: { per_question: [{ id: "q-A", score }, { id: "q-2", score: 1 }] } });
  let attempts: unknown[] | null = null;
  await page.route("**/attempts?all=true", route => attempts ? route.fulfill({ json: { attempts } }) : route.fulfill({ status: 503, json: {} }));
  await page.getByRole("button", { name: "Результаты" }).click();
  await page.getByRole("button", { name: "Анализ работы" }).click();
  const panel = page.locator(".class-report");
  await expect(panel.getByRole("alert")).toContainText("Не удалось загрузить результаты.");
  attempts = [work(100, 1), work(50, 0), work(null, 0)];
  await panel.getByRole("button", { name: "Обновить" }).click();
  for (const text of ["Учтены 2 работы", "Ещё 1 работа ждёт", "85–100%", "Вопрос 1 (Вариант A)"]) await expect(panel).toContainText(text);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await panel.getByRole("button", { name: "Скопировать" }).click();
  await expect(panel.getByRole("status")).toHaveText("Сводка скопирована.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/Сдано: 24\.10\.2026\n[^]*Качество знаний: 50%/);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await panel.getByRole("button", { name: "Скопировать" }).click();
  await expect(panel.getByRole("textbox")).toBeFocused();
  // New results that fail to load: the old figures stay under a warning and cannot be copied.
  attempts = null;
  await page.route("**/attempts?page=0", route => route.fulfill({ json: { attempts: [], summary: { count: 4, graded_count: 3, pending_review: 1, average: 80 }, total_pages: 1 } }));
  await page.locator(".kpi-refresh button").click();
  await expect(panel.getByRole("alert")).toContainText("Не удалось обновить результаты.");
  await expect(panel).toContainText("Учтены 2 работы");
  await expect(panel.getByRole("button", { name: "Скопировать" })).toHaveCount(0);
});

const pupil = (n: number) => ({ id: `a${n}`, link_id: "l1", student_id: `s${n}`, student_name: `Ученик ${n}`, student_email: `s${n}@${n === 60 ? "mail" : "school"}.kz`, variant_name: "Variant A", percentage: 100, answers: {}, result: { per_question: [] }, submitted_at: "2026-10-24T09:30:00Z" });
const members = Array.from({ length: 60 }, (_, i) => ({ id: `m${i + 1}`, email: `s${i + 1}@school.kz`, student_id: i < 59 ? `s${i + 1}` : null, name: i < 59 ? `Ученик ${i + 1}` : null }));
/** `done` of the 60 students have submitted; the journal is paged by 50. Requests with `fail` in the URL fail; the next one with `hold` is answered, as of its start, on `release`. */
type State = { done: number; classes?: string[]; roster?: typeof members; fail?: string; hold?: string; release?: () => void };
async function openResults(page: Page, state: State) {
  await page.clock.install();
  page.on("dialog", dialog => dialog.accept());
  await openTeacherTest(page);
  await page.waitForLoadState("networkidle"); // the requests below are only those of the reloaded page
  const requests: string[] = [], classes = state.classes ?? ["7А"];
  const calls = (part: string) => requests.filter(url => url.includes(part)).length;
  await page.route(/\/(share|classes|attempts.*|links\/.*)$/, async route => {
    const url = route.request().url();
    requests.push(url);
    const from = Number(new URL(url).searchParams.get("page")) * 50;
    const everyone = Array.from({ length: state.done }, (_, i) => pupil(state.done - i));
    const json = url.endsWith("/share") ? { links: classes.map((name, i) => ({ id: `l${i + 1}`, token: "t", url: "https://example.test/s/t", variant_name: "Variant A", class_id: name, is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z" })) }
      : url.endsWith("/classes") ? { classes: classes.map(name => ({ id: name, name, is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: state.roster ?? members })) }
      : { attempts: url.includes("all=true") ? everyone.slice(0, state.fail === "2 works" ? -2 : undefined) : everyone.slice(from, from + 50), summary: { count: state.done, graded_count: state.done, pending_review: 0, average: 100 }, page: 0, page_size: 50, total_pages: Math.ceil(state.done / 50), has_more: false };
    if (state.hold && url.includes(state.hold)) await new Promise<void>(release => Object.assign(state, { hold: "", release }));
    // Failures start once the page has its first results; without any, the tab shows only the error.
    return route.fulfill(state.fail && calls("/api/classes") && url.includes(state.fail) ? { status: 503, json: { error: "down" } } : { json });
  });
  await page.reload();
  await expect.poll(() => calls("/api/classes")).toBe(1);
  await page.getByRole("button", { name: "Результаты" }).click();
  return calls;
}
const block = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Кто ещё не отправил работу" }) });
const names = (page: Page) => block(page).getByRole("listitem");
const press = (page: Page, name: string) => page.getByRole("button", { name }).first().click();
/** Runs `act`, waits for the end of a request with `url` and lets the page show its answer. */
async function finished(page: Page, url: string, act: () => unknown) {
  await Promise.all([page.waitForEvent("requestfinished", request => request.url().includes(url)), act()]);
  await page.clock.runFor(1000);
}
/** Holds the first request with `url` that `act` causes; returns what lets it go. */
async function held(state: State, url: string, act: () => unknown) {
  state.hold = url;
  await act();
  await expect.poll(() => state.hold).toBe("");
  return state.release!;
}

test("lists who has not submitted, copies the names and follows the results", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const state: State = { done: 57 };
  const calls = await openResults(page, state);
  await expect(block(page).getByText("Не сдали: 3 из 60")).toBeVisible();
  await expect(names(page)).toHaveText(["s60@school.kz", "Ученик 58", "Ученик 59"]);
  await block(page).getByRole("button", { name: "Скопировать список: 7А" }).click();
  await expect(block(page).getByRole("status")).toHaveText("Список скопирован.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("s60@school.kz\nУченик 58\nУченик 59");
  // The usual 10-second refresh updates the block without loading classes or every attempt again.
  state.done = 58;
  await page.clock.runFor(10_500);
  await expect(block(page).getByText("Не сдали: 2 из 60")).toBeVisible();
  await expect(block(page).getByRole("status")).toHaveText("");
  expect([calls("all=true"), calls("/api/classes")]).toEqual([1, 2]);
  // The last student signs in for the first time with a Google email unlike the account's: the roster is loaded for them and once they are known, not on every poll.
  Object.assign(state, { done: 60, roster: members.map(member => ({ ...member, student_id: member.id.replace("m", "s") })) });
  await page.clock.runFor(10_500);
  await expect(block(page).getByText("Сдали все ученики класса.")).toBeVisible();
  await page.clock.runFor(20_500);
  expect(calls("/api/classes")).toBe(4);
  // Further journal pages cannot show who is new, so nothing is claimed there.
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(block(page)).toHaveCount(0);
});

test("an answer that comes late never puts a student who has submitted back on the list", async ({ page }) => {
  const state: State = { done: 57 };
  // The full list asked for at 57 works, then a usual refresh asked for at 58, is overtaken by the next one.
  for (const [late, done] of [["all=true", 58], ["page=0", 59]] as const) {
    const release = await held(state, late, () => done === 58 ? openResults(page, state) : page.clock.runFor(10_500));
    state.done = done;
    await page.clock.runFor(10_500);
    await expect(block(page).getByText(`Не сдали: ${60 - done} из 60`)).toBeVisible();
    await finished(page, late, release);
    await expect(names(page)).toHaveText(["s60@school.kz", "Ученик 59"].slice(0, 60 - done));
  }
});

test("whole classes with long names fit a phone, scroll by keyboard and are copied one by one", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openResults(page, { done: 0, classes: ["7А", "Ұ".repeat(48)], roster: [{ ...members[0], name: "Ф".repeat(120) }, ...members.slice(1)] });
  await expect(names(page)).toHaveCount(120);
  await block(page).getByRole("button").first().press("Tab");
  await expect(block(page).getByRole("list", { name: "7А" })).toBeFocused();
  expect(await block(page).evaluate(node => [node, ...node.querySelectorAll("*")].every(part => part.scrollWidth <= part.clientWidth || !part.clientWidth))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  // Both classes miss the same students; the answer is shown only for the class whose button was pressed.
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("denied")); });
  await press(page, "Скопировать список: 7А");
  await expect(block(page).getByRole("status")).toHaveText(["Не удалось скопировать. Выделите текст и скопируйте его вручную.", ""]);
});

test("an action finished after a change of tab neither shows names loaded earlier nor hides new ones", async ({ page }) => {
  const state: State = { done: 57 };
  await openResults(page, state);
  // A reset ends on another tab; its reload is answered before the return to the results, then after it.
  for (const answered of ["before", "after"]) {
    await expect(names(page)).toHaveCount(3);
    await page.locator("details summary").first().click();
    const finishReset = await held(state, "/reset", () => press(page, "Разрешить пересдачу"));
    await press(page, "Вопросы");
    const answerReload = await held(state, "page=0", finishReset);
    if (answered === "before") await finished(page, "/classes", answerReload);
    const answerPoll = await held(state, "page=0", () => finished(page, "/classes", () => press(page, "Результаты")));
    if (answered === "after") await finished(page, "/classes", answerReload);
    await expect(block(page).getByRole("status")).toHaveText("Загрузка...");
    answerPoll();
  }
  await press(page, "Поделиться");
  const finishClosing = await held(state, "/links/", () => press(page, "Закрыть"));
  await press(page, "Результаты");
  await expect(names(page)).toHaveCount(3);
  await finished(page, "/classes", finishClosing);
  await expect(names(page)).toHaveCount(3);
});

test("a refresh counts as asked when its attempts are asked for, and only for the journal page now open", async ({ page }) => {
  const state: State = { done: 57 };
  await openResults(page, state);
  await expect(names(page)).toHaveCount(3);
  // The refresh is pressed before the poll starts but asks for attempts after it, when one more student has submitted.
  const answerShare = await held(state, "/share", () => press(page, "Обновить"));
  const answerPoll = await held(state, "page=0", () => page.clock.runFor(10_500));
  state.done = 58;
  answerShare();
  await expect(names(page)).toHaveText(["s60@school.kz", "Ученик 59"]);
  await finished(page, "page=0", answerPoll);
  await expect(names(page)).toHaveText(["s60@school.kz", "Ученик 59"]);
  // A poll of the previous opening of the tab changes nothing in the new one.
  const answerOldPoll = await held(state, "page=0", () => page.clock.runFor(10_500));
  await press(page, "Вопросы");
  await press(page, "Результаты");
  await expect(names(page)).toHaveCount(2);
  await finished(page, "page=0", answerOldPoll);
  await expect(names(page)).toHaveCount(2);
  // A reset started on the second page ends on the first one: its reload asks for the second page.
  const works = page.locator("details summary");
  await press(page, "Далее");
  await expect(works).toHaveCount(8);
  await works.first().click();
  const finishReset = await held(state, "/reset", () => press(page, "Разрешить пересдачу"));
  await press(page, "Назад");
  await expect(works).toHaveCount(50);
  await finished(page, "page=1", finishReset);
  await expect(works).toHaveCount(50);
  await expect(names(page)).toHaveCount(2);
});

for (const fail of ["/api/classes", "all=true", "page=0", "2 works"]) {
  test(`no names are shown when ${fail} cannot be loaded in full; the list comes back after a refresh`, async ({ page }) => {
    const state: State = { done: 57, fail };
    const calls = await openResults(page, state);
    await expect(block(page).getByRole("status")).toHaveText("Сейчас нельзя точно сказать, кто не сдал. Нажмите «Обновить».");
    for (const wait of [10_500, 10_500]) await finished(page, "page=0", () => page.clock.runFor(wait));
    await expect(names(page)).toHaveCount(0);
    // An expensive full load is not repeated for the same journal until the teacher asks.
    expect(calls("all=true")).toBe(fail === "page=0" ? 0 : 1);
    state.fail = "";
    await page.getByRole("button", { name: "Обновить" }).click();
    await expect(names(page)).toHaveCount(3);
  });
}
