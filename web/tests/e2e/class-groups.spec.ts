import { expect, test, type Page } from "@playwright/test";
import { dictionaries } from "../../lib/i18n/dictionaries";

// "Split into groups" on the class card, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const long = "Нұрмұхаммедова-Бекмұханбетова Аяулым Бауыржанқызы";
const seven = ["Ахметов Нұрлан", "Серікова Айгерім", "Ким Виктор", "Әбенова Әсел", "Иванова Мария", "Оспанов Ерлан", null];
const row = (names: (string | null)[], id = "c1", is_active = true) => ({ id, name: "7А", is_active, created_at: "2026-09-01T00:00:00Z",
  web_class_members: names.map((shown, i) => ({ id: `${id}-m${i}`, email: `pupil${i}@school.kz`, student_id: null, created_at: "2026-09-01T00:00:00Z", full_name: shown, name: shown })) });

async function openClasses(page: Page, classes: ReturnType<typeof row>[], locale: keyof typeof dictionaries = "ru") {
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
  const words = dictionaries[locale].classes.groups;
  const dialog = page.getByRole("dialog", { name: words.open });
  const cards = dialog.locator(".groups-list section");
  return {
    seen, words, dialog, cards,
    opener: page.getByRole("button", { name: words.open }),
    button: (name: string) => dialog.getByRole("button", { name, exact: true }),
    number: dialog.getByRole("combobox"),
    sizes: () => cards.evaluateAll(parts => parts.map(part => part.querySelectorAll("li").length).sort()),
    names: () => cards.getByRole("listitem").allInnerTexts(),
  };
}

test("the class is split by the number of groups or by their size, and nobody is left alone", async ({ page }) => {
  const { seen, words, dialog, opener, button, number, sizes, names, cards } = await openClasses(page, [row(seven)]);
  await opener.click();
  await expect(dialog).toBeFocused();
  // Four groups of 7 would leave somebody alone, so three is the most.
  await expect(number).toHaveValue("3");
  await expect(number.getByRole("option")).toHaveText(["2", "3"]);
  await number.selectOption("2");
  await expect(cards.getByRole("heading")).toHaveText(["Группа 1", "Группа 2"]);
  expect(await sizes()).toEqual([3, 4]);
  await button(words.size).click();
  await expect(button(words.size)).toHaveAttribute("aria-pressed", "true");
  await expect(number).toHaveValue("2");
  await expect(cards).toHaveCount(3);
  expect(await sizes()).toEqual([2, 2, 3]);
  const shown = await names();
  expect(shown).toHaveLength(7);
  expect(shown).toEqual(expect.arrayContaining(seven.slice(0, 6)));
  expect(shown.filter(name => /^Ученик №\s\d$/.test(name))).toHaveLength(1);
  await expect(dialog).not.toContainText("@");
  // Each way of splitting keeps its own number.
  await button(words.count).click();
  await expect(number).toHaveValue("2");
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("absent students leave the groups, and come back to the same places", async ({ page }) => {
  const { words, dialog, opener, button, sizes, names, cards } = await openClasses(page, [row(seven)]);
  await opener.click();
  await button(words.size).click();
  const before = await names();
  const together = () => cards.evaluateAll(parts => parts.map(part => [...part.querySelectorAll("li")].map(item => item.textContent)));
  const pairs = await together();
  await dialog.getByText(words.markAbsent).click();
  const away = (name: string) => dialog.getByRole("checkbox", { name });
  await away("Ким Виктор").check();
  await expect(dialog.getByText(`${words.markAbsent} (1)`)).toBeVisible();
  await expect(cards.getByText("Ким Виктор")).toHaveCount(0);
  expect(await sizes()).toEqual([2, 2, 2]);
  // Whoever still has a partner stays with them: at most one student changes places.
  const kept = (await together()).filter(pair => pairs.some(old => pair.every(name => old.includes(name))));
  expect(kept.length).toBeGreaterThanOrEqual(2);
  await away("Ким Виктор").uncheck();
  expect(await names()).toEqual(before);

  for (const name of ["Ким Виктор", "Иванова Мария", "Оспанов Ерлан", "Әбенова Әсел"]) await away(name).check();
  await expect(cards).toHaveCount(0);
  await expect(dialog.getByText(words.tooFew)).toBeVisible();
  await expect(button(words.again)).toHaveCount(0);
  await away("Ким Виктор").uncheck();
  await expect(cards).toHaveCount(2);
});

test("shuffling changes the groups but not the settings; closing keeps them, a reload starts anew", async ({ page }) => {
  const { seen, words, dialog, opener, button, number, names, cards } = await openClasses(page, [row(Array.from({ length: 28 }, (_, i) => `Оқушы ${"абвгд"[i % 5]}${"жзиешщэ"[i % 7]}`))]);
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(cards).toHaveCount(4);
  await number.selectOption("7");
  await dialog.getByText(words.markAbsent).click();
  await dialog.getByRole("checkbox").first().check();
  const before = await names();
  await button(words.again).click();
  const after = await names();
  expect(after).not.toEqual(before);
  expect([...after].sort()).toEqual([...before].sort());
  await expect(number).toHaveValue("7");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  expect(await names()).toEqual(after);
  await expect(dialog.getByText(`${words.markAbsent} (1)`)).toBeVisible();
  await button("Закрыть").click();
  await page.reload();
  await opener.click();
  await expect(cards).toHaveCount(4);
  expect(await names()).toHaveLength(28);
  expect(seen).toEqual({ writes: [], errors: [] });
});

test("a student removed from the class is not in the groups when they are opened again", async ({ page }) => {
  const list = [row(seven)];
  const { dialog, opener, names, button } = await openClasses(page, list);
  await opener.click();
  const kept = (await names()).filter(name => name !== "Ким Виктор");
  await button("Закрыть").click();
  await page.route("**/api/classes/c1/members/c1-m2", route => { list[0].web_class_members = list[0].web_class_members.filter(member => member.id !== "c1-m2"); return route.fulfill({ json: {} }); });
  page.once("dialog", confirm => confirm.accept());
  await page.locator(".list-item", { hasText: "Ким Виктор" }).getByRole("button", { name: "Убрать" }).click();
  await expect(page.locator(".list-item")).toHaveCount(6);
  await opener.click();
  // The student without a name is called by the number in the list, which may have changed.
  const nameless = (name: string) => name.replace(/№\s\d/, "№");
  expect((await names()).map(nameless)).toEqual(kept.map(nameless));
  await expect(dialog).not.toContainText("Ким Виктор");
});

test("the list is copied as text, and shown for copying by hand when the browser refuses", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => {
    const state = window as unknown as { refuse?: boolean; copied?: string };
    if (state.refuse) throw new Error("denied");
    state.copied = text;
  } } }));
  const { dialog, opener, button, number, cards, names } = await openClasses(page, [row(seven)]);
  await opener.click();
  await number.selectOption("2");
  await button("Скопировать список").click();
  await expect(dialog.getByRole("status")).toHaveText("Список скопирован.");
  const shown = await names();
  const expected = `7А\nГруппа 1: ${shown.slice(0, 3).join(", ")}\nГруппа 2: ${shown.slice(3).join(", ")}`;
  const plain = (text: string) => text.replaceAll("\u00a0", " ");
  expect(plain(await page.evaluate(() => (window as unknown as { copied: string }).copied))).toBe(plain(expected));
  await number.selectOption("3");
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await page.evaluate(() => { (window as unknown as { refuse: boolean }).refuse = true; });
  await button("Скопировать список").click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await expect(dialog.getByRole("textbox")).toHaveValue(/^7А\nГруппа 1: .+\nГруппа 2: .+\nГруппа 3: .+$/);
  await expect(dialog.getByLabel("Список групп")).toBeFocused();

  // Any change takes the field away for good, also when the groups become the same again.
  await dialog.getByText("Отметить отсутствующих").click();
  const first = dialog.getByRole("checkbox").first();
  await first.check();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await first.uncheck();
  await expect(cards).toHaveCount(3);
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(first).toBeFocused();
  for (const change of [() => button("Сколько в группе").click(), () => number.selectOption("3"), () => button("Перемешать ещё раз").click()]) {
    await button("Скопировать список").click();
    await expect(dialog.getByRole("textbox")).toBeVisible();
    await change();
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
  }
});

test("shuffling four students always gives other pairs", async ({ page }) => {
  const { opener, button, cards } = await openClasses(page, [row(seven.slice(0, 4))]);
  await opener.click();
  const partner = async () => (await cards.filter({ hasText: "Ким Виктор" }).getByRole("listitem").allInnerTexts()).find(name => name !== "Ким Виктор");
  for (let i = 0; i < 12; i++) {
    const before = await partner();
    await button("Перемешать ещё раз").click();
    expect(await partner()).not.toBe(before);
  }
});

test("the button stands beside the picker on active classes, and a class of three gets an explanation", async ({ page }) => {
  const { words, opener, dialog, cards } = await openClasses(page, [row(seven.slice(0, 3)), row(seven, "c2", false), row(seven.slice(0, 1), "c3")]);
  await expect(page.locator(".class-card")).toHaveCount(3);
  await expect(opener).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Кто отвечает?" })).toHaveCount(1);
  await opener.click();
  await expect(dialog.getByText(words.tooFew)).toBeVisible();
  await expect(cards).toHaveCount(0);
});

test("focus stays inside, and the page behind does not scroll", async ({ page }) => {
  const { opener, button } = await openClasses(page, [row(seven)]);
  await opener.click();
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest(".groups")))).toBe(true);
  }
  await button("На весь экран").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.classList.contains("groups"))).toBe(true);
  await expect(button("На весь экран")).toBeHidden();
});

for (const locale of ["ru", "kk", "en"] as const) {
  test(`on a phone and a projector names and buttons fit (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const { words, dialog, opener, button, cards } = await openClasses(page, [row([long, ...seven, ...seven])], locale);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await opener.click();
    await button(words.size).click();
    await dialog.getByText(words.markAbsent).click();
    for (const size of [{ width: 360, height: 740 }, { width: 844, height: 390 }, { width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      await page.setViewportSize(size);
      await expect(cards).toHaveCount(7);
      const wide = await dialog.evaluate(root => [root, ...root.querySelectorAll(".board-body, .tabs, button, section, li, label")].filter(part => part.scrollWidth > part.clientWidth + 1).map(part => part.className || part.tagName));
      expect(wide, JSON.stringify(size)).toEqual([]);
      for (const name of [words.again, words.size]) expect((await button(name).boundingBox())!.height).toBeGreaterThanOrEqual(40);
    }
  });
}
