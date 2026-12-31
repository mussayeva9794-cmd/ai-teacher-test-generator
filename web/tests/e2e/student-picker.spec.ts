import { expect, test, type Page } from "@playwright/test";

// "Who answers?" on the class card, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const long = "Нұрмұхаммедова-Бекмұханбетова Аяулым Бауыржанқызы";
type Name = string | null;
const texts = {
  ru: { open: "Кто отвечает?", next: "Следующий ученик", absent: "Нет на уроке", again: "Начать новый круг", done: "Все ответили", student: "Ученик №\u00a01" },
  kk: { open: "Кім жауап береді?", next: "Келесі оқушы", absent: "Сабақта жоқ", again: "Жаңа айналымды бастау", done: "Барлығы жауап берді", student: "№\u00a01 оқушы" },
  en: { open: "Who answers?", next: "Next student", absent: "Not in class", again: "Start a new round", done: "Everyone has answered", student: "Student No.\u00a01" },
};
const row = (id: string, name: string, names: Name[], is_active = true) => ({ id, name, is_active, created_at: "2026-09-01T00:00:00Z",
  web_class_members: names.map((shown, i) => ({ id: `${id}-m${i}`, email: `pupil${i}@school.kz`, student_id: null, created_at: "2026-09-01T00:00:00Z", full_name: shown, name: shown })) });

async function openClasses(page: Page, classes: ReturnType<typeof row>[], locale: keyof typeof texts = "ru") {
  const seen = { writes: [] as string[], errors: [] as string[] };
  page.on("pageerror", error => seen.errors.push(error.message));
  page.on("request", request => { if (request.method() !== "GET") seen.writes.push(`${request.method()} ${request.url()}`); });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/**", route => route.fulfill({ status: 404, json: { error: "Not mocked" } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes } }));
  await page.goto("/classes");
  const words = texts[locale];
  const opener = page.getByRole("button", { name: words.open });
  const picker = page.getByRole("dialog", { name: words.open });
  return { seen, words, opener, picker, name: picker.getByRole("heading"), button: (name: string) => picker.getByRole("button", { name, exact: true }) };
}
const fits = (page: Page) => page.evaluate(() => {
  const dialog = document.querySelector(".picker");
  return document.documentElement.scrollWidth <= window.innerWidth && (!dialog || [dialog, ...dialog.querySelectorAll(".board-body, h2")].every(part => part.scrollWidth <= part.clientWidth + 1));
});
const everyName = ["Ахметов Нұрлан", "Серікова Айгерім", "Ким Виктор", "Әбенова Әсел", null];

test("everyone is called once, then a new round starts with somebody else", async ({ page }) => {
  const { seen, opener, picker, name, button } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.click();
  await expect(picker).toBeFocused();
  await expect(picker.getByText("Осталось: 4 из 5")).toBeVisible();
  const called = [await name.innerText()];
  // Every key of the board mode, a clicker's PageDown, and Space again after a click on the button.
  for (const key of ["Space", "Enter", "ArrowRight"]) { await page.keyboard.press(key); called.push(await name.innerText()); }
  await button("Следующий ученик").click();
  called.push(await name.innerText());
  expect([...called].sort()).toEqual([...everyName.slice(0, 4), "Ученик №\u00a01"].sort());
  await expect(picker.getByText("Осталось: 0 из 5")).toBeVisible();
  await expect(picker).not.toContainText("@");

  await page.keyboard.press("PageDown");
  await expect(name).toHaveText("Все ответили");
  await page.keyboard.press("Space"); // one key too many does not lose the list
  await expect(name).toHaveText("Все ответили");
  await picker.getByText("Уже отвечали: 5").click();
  await expect(picker.getByRole("listitem")).toHaveText(called);
  await button("Начать новый круг").click();
  await expect(picker.getByText("Осталось: 4 из 5")).toBeVisible();
  await expect(name).not.toHaveText(called[4]);
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("an absent student leaves the round and can be brought back, also when nobody is left", async ({ page }) => {
  const { opener, picker, name, button } = await openClasses(page, [row("c1", "7А", everyName.slice(0, 3))]);
  await opener.click();
  const away = await name.innerText();
  await button("Нет на уроке").click();
  await expect(name).not.toHaveText(away);
  await expect(picker.getByText("Осталось: 1 из 2")).toBeVisible();
  for (let i = 0; i < 2; i++) await page.keyboard.press("Space");
  await button("Начать новый круг").click();
  await expect(picker.getByText("Осталось: 1 из 2")).toBeVisible();

  await picker.getByText("Нет на уроке: 1").click();
  const back = button(`Вернуть: ${away}`);
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(picker.getByText("Осталось: 2 из 3")).toBeVisible();
  await expect(picker).toBeFocused();

  for (let i = 0; i < 3; i++) await button("Нет на уроке").click();
  await expect(name).toHaveText("Все ученики отмечены как отсутствующие");
  await button("Вернуть всех").click();
  await expect(picker.getByText("Осталось: 2 из 3")).toBeVisible();
});

test("the round survives closing and a reload, and the tab keeps no names or emails", async ({ page }) => {
  const { opener, picker, name } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  const current = await name.innerText();
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
  await opener.click();
  await expect(name).toHaveText(current);
  await page.reload();
  await opener.click();
  await expect(name).toHaveText(current);
  await expect(picker.getByText("Осталось: 3 из 5")).toBeVisible();
  const kept = await page.evaluate(() => JSON.stringify(Object.values(sessionStorage)));
  expect(kept).toContain("c1-m");
  expect(kept).not.toMatch(/@|\p{Script=Cyrillic}/u);
});

test("without storage the round still goes on after closing", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, "sessionStorage", { get() { throw new Error("blocked"); } }));
  const { seen, opener, name, button } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.click();
  await page.keyboard.press("Space");
  const current = await name.innerText();
  await button("Закрыть").click();
  await opener.click();
  await expect(name).toHaveText(current);
  expect(seen.errors).toEqual([]);
});

test("a double click or a held key calls one student, and focus stays inside", async ({ page }) => {
  const { opener, picker, name, button } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.click();
  await button("Следующий ученик").dblclick();
  await expect(picker.getByText("Осталось: 3 из 5")).toBeVisible();
  for (let i = 0; i < 4; i++) await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await expect(picker.getByText("Осталось: 2 из 5")).toBeVisible();
  await button("Следующий ученик").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(picker.getByText("Осталось: 1 из 5")).toBeVisible();
  await expect(name.locator("xpath=..")).toHaveAttribute("aria-live", "polite");
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest(".picker")))).toBe(true);
  }
});

test("only an active class of two or more offers it, and the card explains the numbers", async ({ page }) => {
  await openClasses(page, [row("c1", "7А", ["Ким Ян", "Ким Ян", null]), row("c2", "7Б", ["Один Ученик"]), row("c3", "7В", everyName, false), row("c4", "7Г", [])]);
  const cards = page.locator(".class-card");
  await expect(cards).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Кто отвечает?" })).toHaveCount(1);
  await expect(cards.first().getByText(/Ученик №\s\d/)).toHaveCount(3);
  await cards.first().getByRole("button", { name: "Кто отвечает?" }).click();
  await expect(page.locator(".picker h2")).toHaveText(/^(Ким Ян \(№\s\d\)|Ученик №\s\d)$/);
});

test("a student removed while the round is on is not called", async ({ page }) => {
  const list = [row("c1", "7А", everyName.slice(0, 3))];
  const { opener, picker, name, button } = await openClasses(page, list);
  await opener.click();
  const current = await name.innerText();
  await button("Закрыть").click();
  const gone = list[0].web_class_members.find(member => member.name === current)!;
  await page.route(`**/api/classes/c1/members/${gone.id}`, route => { list[0].web_class_members = list[0].web_class_members.filter(member => member !== gone); return route.fulfill({ json: {} }); });
  page.once("dialog", dialog => dialog.accept());
  await page.locator(".list-item", { hasText: gone.email }).getByRole("button", { name: "Убрать" }).click();
  await expect(page.locator(".list-item")).toHaveCount(2);
  await opener.click();
  await expect(picker.getByText("Осталось: 1 из 2")).toBeVisible();
  await expect(name).not.toHaveText(current);
});

test("a class of 40 on a phone: the next name is in sight even with the list open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  const { opener, picker, name } = await openClasses(page, [row("c1", "7А", Array.from({ length: 40 }, (_, i) => `Оқушы ${"абвгд"[i % 5]}${"клмнопрс"[i >> 3 & 7]}${"жзиешщэю"[i % 8]}`))]);
  await opener.click();
  for (let i = 0; i < 38; i++) await page.keyboard.press("ArrowRight");
  await picker.getByText("Уже отвечали: 38").click();
  await picker.getByRole("listitem").last().scrollIntoViewIfNeeded();
  await page.keyboard.press("Space");
  await expect(picker.getByText("Осталось: 0 из 40")).toBeVisible();
  await expect(name).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toBe(true);
});

test("full screen opened from the keyboard leaves the keys working", async ({ page }) => {
  const { opener, picker, name, button } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.click();
  const before = await name.innerText();
  await button("На весь экран").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains("picker"))).toBe(true);
  await expect(button("На весь экран")).toBeHidden();
  await expect(picker).toBeFocused();
  await page.keyboard.press("Space");
  await expect(name).not.toHaveText(before);
  await expect(picker.getByText("Осталось: 3 из 5")).toBeVisible();
});

test("Enter pressed again and again on the next button stops at the end of the round", async ({ page }) => {
  const { opener, picker, name, button } = await openClasses(page, [row("c1", "7А", everyName)]);
  await opener.click();
  await button("Следующий ученик").focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
  await expect(button("Следующий ученик")).toBeFocused();
  for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
  await expect(name).toHaveText("Все ответили");
  await expect(picker).toBeFocused();
  await expect(picker.getByText("Уже отвечали: 5")).toBeVisible();
  await button("Начать новый круг").focus();
  await page.keyboard.press("Enter");
  await expect(picker.getByText("Осталось: 4 из 5")).toBeVisible();
  await expect(picker).toBeFocused();
});

test("the Kazakh buttons that bring students back fit a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { opener, picker, button } = await openClasses(page, [row("c1", "7А", [long, null])], "kk");
  await opener.click();
  for (let i = 0; i < 2; i++) await button("Сабақта жоқ").click();
  await picker.getByText("Сабақта жоқтар: 2").click();
  await expect(picker.getByRole("button", { name: /^Қайта қосу: / })).toHaveCount(2);
  const wide = await picker.getByRole("button").evaluateAll(buttons => buttons.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth).length);
  expect(wide).toBe(0);
  expect(await fits(page)).toBe(true);
  await button("Барлығын қайта қосу").click();
  await expect(picker.getByText("Қалғаны: 1 / 2")).toBeVisible();
});

for (const locale of ["ru", "kk", "en"] as const) {
  test(`on a phone and a projector the longest name fits, no email is shown (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const { words, opener, picker, name, button } = await openClasses(page, [row("c1", "7А", [long, null])], locale);
    expect(await fits(page)).toBe(true);
    await opener.click();
    const shown: string[] = [];
    for (let i = 0; i < 2; i++) {
      for (const size of [{ width: 360, height: 740 }, { width: 844, height: 390 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
        await page.setViewportSize(size);
        expect(await fits(page)).toBe(true);
        await expect(name).toBeInViewport({ ratio: 1 });
        await expect(button(words.absent)).toBeInViewport({ ratio: 1 });
        await expect(button(words.next)).toBeInViewport({ ratio: 1 });
      }
      shown.push(await name.innerText());
      await expect(picker).not.toContainText("@");
      await button(words.next).click();
    }
    expect(shown.sort()).toEqual([long, words.student].sort());
    await expect(name).toHaveText(words.done);
    await expect(button(words.again)).toBeInViewport({ ratio: 1 });
  });
}
