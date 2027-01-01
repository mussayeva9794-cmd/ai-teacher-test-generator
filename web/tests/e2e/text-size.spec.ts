import { expect, test, type Page } from "@playwright/test";

// The text size control on the student page, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const user = {
  id: "student-1", aud: "authenticated", role: "authenticated", email: "student@example.com",
  app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик Тестов" }, created_at: "2026-10-01T00:00:00Z",
};
const long = "Взаимодействие электромагнитного излучения с веществом и правдоподобнейшее объяснение";
const wide = "$\\int_0^1 \\frac{x^2+3x+1}{\\sqrt{x^4+1}}\\,dx = a+b+c+d+e+f+g+h$";
const typed = { id: "q0", type: "short_answer", question: "Отан деген не?", skill_tag: "" };
const questions = [
  typed,
  { id: "q1", type: "multiple_choice", question: `Чему равно ${wide}?`, options: [long, wide, "Сверхдостопримечательнейшийнеделимыйответ"], skill_tag: "" },
  { id: "q2", type: "matching", question: "Соотнесите", pairs: [{ left: long, right: "1" }, { left: "$\\frac{1}{4}$", right: "2" }], match_options: ["Достопримечательность и ещё несколько длинных слов", "Рим"], skill_tag: "" },
  { id: "q3", type: "ordering", question: "Расположите по порядку", items: ["Индустриализация", long, "$a^2$"], skill_tag: "" },
  { id: "q4", type: "problem", answer_kind: "expression", question: "Упростите", skill_tag: "" },
  { id: "q5", type: "problem", answer_kind: "number", unit: "км/ч", question: "Найдите скорость", skill_tag: "" },
  { id: "q6", type: "essay", question: "Эссе", copy_text: long, min_words: 50, criteria: [{ name: "Содержание", points: 4 }], skill_tag: "" },
];
const review = [
  { id: "q0", question: typed.question, given: "Туған жер", correct: "Отан", score: 0, explanation: `Объяснение: ${wide}`, checked: true },
  { id: "q3", question: "Расположите по порядку", given: long, correct: long, score: 0.5, explanation: long, checked: true },
];

async function openTest(page: Page, { strict = false, lang = "ru", list = questions as object[] } = {}) {
  const requests: string[] = [], events: string[] = [], problems: string[] = [];
  const now = () => new Date().toISOString();
  page.on("pageerror", error => problems.push(error.message));
  page.on("console", message => { if (message.type() === "error" && /hydrat|did not match/i.test(message.text())) problems.push(message.text()); });
  await page.context().addCookies([{ name: "mugalim_lang", value: lang, url: "http://127.0.0.1:4173" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route(url => url.pathname.startsWith("/api/share/"), route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path.endsWith("/events")) { events.push(route.request().postDataJSON().kind); return route.fulfill({ json: { leaves: 0, locked: false, server_now: now() } }); }
    if (path.endsWith("/draft")) return route.fulfill({ json: { saved_at: now() } });
    if (path.endsWith("/submit")) return route.fulfill({ json: { percentage: 50, review } });
    return route.fulfill({ json: {
      submitted: false, title: "Контрольная: электромагнитное взаимодействие", topic: "Электродинамика", language: "kazakh", variant_name: "Variant A",
      variant: { instructions: "", questions: list }, answers: {}, closes_at: new Date(Date.now() + 3_000_000).toISOString(), saved_at: now(), server_now: now(), question_count: list.length,
      settings: { one_question_at_a_time: strict, reveal_score: true, strict_mode: strict, leave_limit: 0, question_seconds: strict ? 600 : 0 },
      ...(strict ? { student_label: "Ученик", integrity: { leaves: 0, locked: false }, strict_progress: { current_index: 0, question_started_at: now(), finished: false } } : {}),
    } });
  });
  await page.goto("/s/size-token");
  await expect(page.locator("section.student-card")).toHaveCount(list.length);
  return { requests, events, problems };
}

const toggle = (page: Page) => page.getByRole("button", { name: "Размер текста" });
const sizes = (page: Page) => page.getByRole("group", { name: "Размер текста" });
const pick = (page: Page, name: string) => sizes(page).getByRole("button", { name, exact: true });
const fontSize = (page: Page, selector: string) => page.locator(selector).first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));

/** Nothing reaches past the screen; a wide formula may scroll in its own place. */
async function expectNoOverflow(page: Page) {
  const result = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const outside = [...document.querySelectorAll(".topbar *, main *")].filter(node => {
      if (node.closest(".katex, .sr-only, .strict-watermark")) return false;
      const box = node.getBoundingClientRect();
      const card = node.parentElement!.closest(".panel")?.getBoundingClientRect();
      return box.width > 0 && (box.left < -1 || box.right > (card ? card.right : width) + 1);
    }).map(node => `${node.tagName}.${node.className}`);
    return { scroll: document.documentElement.scrollWidth - width, outside };
  });
  expect(result).toEqual({ scroll: 0, outside: [] });
}

for (const strict of [false, true]) {
  test(`a size chosen in the middle of a ${strict ? "strict" : "usual"} test keeps the answer and the cursor and sends nothing`, async ({ page }) => {
    const { requests, events, problems } = await openTest(page, { strict, list: [typed] });
    const field = page.getByLabel("Ваш ответ");
    await field.pressSequentially("Туған жер");
    await expect(page.getByText("Сохранено только что")).toBeVisible();
    await field.press("ArrowLeft");
    await field.evaluate(node => { (node as HTMLElement & { mark?: boolean }).mark = true; });
    const before = { requests: requests.length, text: await fontSize(page, ".question-title") };

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    for (const name of ["Крупный", "Очень крупный", "Обычный", "Очень крупный"]) {
      await pick(page, name).click();
      await expect(sizes(page).locator("[aria-pressed=true]")).toHaveAccessibleName(name);
      // The same element, not a new one with the same text.
      expect(await field.evaluate(node => (node as HTMLElement & { mark?: boolean }).mark)).toBe(true);
      await expect(field).toBeFocused();
    }
    expect(await fontSize(page, ".question-title")).toBeGreaterThan(before.text * 1.3);
    await expect(field).toHaveValue("Туған жер");
    expect(await field.evaluate(node => (node as HTMLTextAreaElement).selectionStart)).toBe(8);
    await toggle(page).click();
    await expect(sizes(page)).toBeHidden();
    // Longer than the autosave delay.
    await page.waitForTimeout(1000);
    expect(requests.length).toBe(before.requests);
    expect(events).toEqual([]);
    expect(problems).toEqual([]);
    await expect(page.getByText("Этот вопрос скрыт")).toHaveCount(0);

    await page.keyboard.type("і");
    await expect(field).toHaveValue("Туған жеір");
  });
}

test("the keyboard alone is enough", async ({ page }) => {
  await openTest(page, { list: [typed] });
  await toggle(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(pick(page, "Крупный")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(pick(page, "Крупный")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(sizes(page)).toBeHidden();
  await expect(toggle(page)).toBeFocused();
});

test("the choice is kept after a reload, works in the sample test and leaves other pages alone", async ({ page }) => {
  const { problems } = await openTest(page, { list: [typed] });
  await toggle(page).click();
  await pick(page, "Крупный").click();
  await page.reload();
  await expect(page.locator("section.student-card")).toHaveCount(1);
  expect(await fontSize(page, "html")).toBeCloseTo(19.2);
  await toggle(page).click();
  await expect(pick(page, "Крупный")).toHaveAttribute("aria-pressed", "true");

  await page.goto("/demo");
  await expect(toggle(page)).toBeVisible();
  await expect.poll(() => fontSize(page, "html")).toBeCloseTo(19.2);
  // A move inside the app, without loading the page again.
  await page.getByRole("link", { name: "Войти" }).click();
  await expect(page).toHaveURL(/login/);
  await expect(toggle(page)).toHaveCount(0);
  expect(await fontSize(page, "html")).toBe(16);
  expect(problems).toEqual([]);
});

test("without storage the size still changes until the page closes", async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ["getItem", "setItem", "removeItem"] as const) {
      const original = Storage.prototype[name] as (...args: string[]) => unknown;
      Storage.prototype[name] = function (this: Storage, ...args: string[]) {
        if (args[0] === "mugalim_text_size") throw new DOMException("blocked", "SecurityError");
        return original.apply(this, args);
      } as never;
    }
  });
  const { problems } = await openTest(page, { list: [typed] });
  await toggle(page).click();
  await pick(page, "Очень крупный").click();
  expect(await fontSize(page, "html")).toBe(24);
  expect(problems).toEqual([]);
});

test("at 320px the largest text wraps in every kind of question and in the review", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 640 });
  await openTest(page);
  await expect(page.locator("math-field")).toBeVisible();
  const normal = { katex: await fontSize(page, ".option .katex"), option: await fontSize(page, ".option"), key: await fontSize(page, ".kazakh-keys button"), select: await fontSize(page, ".match-row select") };
  await toggle(page).click();
  for (const button of await page.locator(".text-size button").all()) {
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  // The open row lies over nothing.
  const row = (await sizes(page).boundingBox())!;
  expect((await page.locator("main").boundingBox())!.y).toBeGreaterThanOrEqual(row.y + row.height);
  await pick(page, "Очень крупный").click();
  expect(await fontSize(page, ".option .katex")).toBeCloseTo(normal.katex * 1.5, 0);
  expect(await fontSize(page, ".option")).toBe(normal.option * 1.5);
  expect(await fontSize(page, ".kazakh-keys button")).toBeCloseTo(normal.key * 1.5, 1);
  expect(await fontSize(page, ".match-row select")).toBe(normal.select * 1.5);

  // The chosen pair is shown in full, on several lines.
  const select = page.locator(".match-row select").first();
  const empty = (await select.boundingBox())!.height;
  await select.selectOption({ index: 1 });
  expect((await select.boundingBox())!.height).toBeGreaterThan(empty + 20);
  await page.locator(".order-list .btn").nth(1).click();
  await expect(page.locator(".order-list li").nth(1)).toContainText("Индустриализация");
  await expectNoOverflow(page);

  await page.getByRole("button", { name: "Проверить и завершить" }).click();
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Да, отправить" }).click();
  await expect(page.locator(".review-item")).toHaveCount(2);
  expect(await fontSize(page, ".review-question")).toBe(24);
  await expectNoOverflow(page);
  await page.getByRole("button", { name: /^Мои ошибки/ }).click();
  await expect(page.locator(".retry").first()).toBeVisible();
  await expectNoOverflow(page);
  await pick(page, "Обычный").click();
  expect(await fontSize(page, ".review-question")).toBe(16);
});

for (const lang of ["ru", "kk", "en"]) {
  test(`the phone header stays in one line with the control (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openTest(page, { lang, list: [typed] });
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      await expectNoOverflow(page);
      const parts = await page.locator(".topbar > *").evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return { left: box.left, right: box.right, middle: box.top + box.height / 2 }; }));
      for (let i = 1; i < parts.length; i += 1) {
        expect(parts[i].left).toBeGreaterThanOrEqual(parts[i - 1].right);
        expect(Math.abs(parts[i].middle - parts[0].middle)).toBeLessThan(2);
      }
      expect((await page.locator(".topbar").boundingBox())!.height).toBeLessThan(76);
    }
  });
}
