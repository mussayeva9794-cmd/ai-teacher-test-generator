import { readFileSync } from "node:fs";
import { expect, test, type FileChooser, type Page } from "@playwright/test";

// Handing a test to a colleague as a file, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
// Headless Chromium replaces a Cyrillic file name with "download" when the system has no UTF-8 locale.
test.use({ launchOptions: { env: { ...process.env, LC_ALL: "C.UTF-8" } } });

const OWN = "77777777-7777-4777-8777-777777777777", COPY = "88888888-8888-4888-8888-888888888888";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "author@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель Автор" }, created_at: "2026-10-01T00:00:00Z" };
const base = { explanation: "", skill_tag: "дроби", correct_answer: "" };
const variant = (letter: string, extra = false) => ({
  title: `Дроби ${letter}`, instructions: "Отвечайте сами.",
  questions: [
    { ...base, id: `${letter}1`, type: "multiple_choice", question: "Сколько будет $\\frac{1}{2}+\\frac{1}{2}$?", options: ["1", "<img src=x onerror=alert(1)>"], correct_answer: "1" },
    { ...base, id: `${letter}2`, type: "matching", question: "Соедините", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }] },
    ...(extra ? [{ ...base, id: `${letter}3`, type: "short_answer", question: "Сколько?", correct_answer: "5" }] : []),
  ],
});
const content = { title: "Дроби: контрольная", topic: "Математика", language: "russian", grade_level: "5 класс", variants: { "Variant A": variant("A"), "Variant B": variant("B"), "Variant C": variant("C"), "Variant D": variant("D", true) } };
type Body = { variants: typeof content.variants; title?: string };

/** `answers`: the statuses of the import requests, in order. */
async function signIn(page: Page, answers = [200]) {
  const saves: Body[] = [], imports: string[] = [];
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  for (const id of [OWN, COPY]) {
    await page.route(`**/api/tests/${id}`, route => {
      if (route.request().method() === "PATCH") saves.push(route.request().postDataJSON());
      return route.fulfill({ json: { test: { ...(id === OWN ? content : JSON.parse(imports.at(-1)!).test), id, owner_id: teacher.id, status: "draft", created_at: "2026-10-20T10:00:00Z" } } });
    });
    await page.route(`**/api/tests/${id}/share`, route => route.fulfill({ json: { links: [] } }));
    await page.route(`**/api/tests/${id}/attempts?**`, route => route.fulfill({ json: { attempts: [], summary: { count: 0, graded_count: 0, pending_review: 0, average: 0 }, page: 0, page_size: 50, total_pages: 0, has_more: false } }));
  }
  await page.route("**/api/tests/import", async route => {
    const status = answers[Math.min(imports.push(route.request().postData()!), answers.length) - 1];
    await new Promise(done => setTimeout(done, 200));
    return route.fulfill(status === 200 ? { json: { id: COPY } } : { status, json: { error: "Could not create the test from the file." } });
  });
  return { saves, imports };
}
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const give = (page: Page) => page.getByRole("button", { name: "Передать коллеге" });
const choose = (page: Page, text: string, name = "test.json") => page.locator('input[type="file"]').setInputFiles({ name, mimeType: "", buffer: Buffer.from(text) });
/** Opened by its address, the page is drawn by the server first: a file chosen before React takes over would be lost. */
async function openFilePage(page: Page) {
  await page.goto("/create/file");
  await page.waitForFunction(() => Object.keys(document.querySelector("input[type=file]") ?? {}).some(key => key.startsWith("__reactProps")));
}
const alertText = (page: Page) => page.locator(".error[role=alert]");

for (const [device, width] of [["phone", 360], ["desktop", 1280]] as const) {
  test(`${device}: a downloaded test opens as the colleague's own draft`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    const { saves, imports } = await signIn(page, [503, 200]);
    await page.goto(`/tests/${OWN}`);
    await expect(give(page)).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    const asked: string[] = [];
    page.on("dialog", dialog => { asked.push(dialog.message()); void dialog.accept(); });
    const [file] = await Promise.all([page.waitForEvent("download"), give(page).click()]);
    expect(file.suggestedFilename()).toBe("Дроби контрольная (для учителя, с ответами).json");
    expect(asked).toEqual(["Скачать тест файлом для другого учителя? В файле есть правильные ответы: отправляйте его только учителю, не ученикам."]);
    await expect(page.locator(".success")).toContainText("Файл скачан. В нём есть правильные ответы: отправьте его учителю, не ученикам.");
    expect(saves).toEqual([]);
    const text = readFileSync(await file.path(), "utf8");
    expect(JSON.parse(text)).toEqual({ format: "mugalim-test", version: 1, test: content });
    expect(text).not.toMatch(/teacher-1|author@|Автор|77777777/);

    // Listening from here on: a key pressed right after the subscription can be faster than the browser's switch to reporting the dialog.
    const choosers: FileChooser[] = [];
    page.on("filechooser", chooser => { choosers.push(chooser); });
    await page.goto("/create");
    await page.getByRole("link", { name: "Открыть файл от коллеги" }).click();
    await expect(page.getByRole("heading", { name: "Тест из файла коллеги" })).toBeVisible();
    const create = page.getByRole("button", { name: "Создать тест", exact: true });
    await expect(create).toHaveCount(0);
    // The button opens the file dialog from the keyboard too.
    await page.getByRole("button", { name: "Выбрать файл" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => choosers.length).toBe(1);
    await choosers[0].setFiles(await file.path());
    const preview = page.getByRole("status").filter({ hasText: "Дроби: контрольная" });
    await expect(preview).toContainText("Математика · 5 класс · Русский");
    await expect(preview).toContainText("Вариантов: 4");
    await expect(preview).toContainText("Вопросов в варианте: 2–3");
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(imports).toEqual([]);

    await create.click();
    await expect(alertText(page)).toHaveText("Не удалось создать тест из файла. Попробуйте ещё раз.");
    await create.dblclick({ force: true });
    await expect(page).toHaveURL(new RegExp(`/tests/${COPY}$`));
    await expect(page.locator(".question-editor")).toHaveCount(2);
    await expect(page.locator(".question-editor.has-problem")).toHaveCount(0);
    expect(imports).toEqual([text, text]);
  });

  test(`${device}: files that are not a test are explained and create nothing`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    const { imports } = await signIn(page);
    await openFilePage(page);
    await expect(page.getByRole("button", { name: "Выбрать файл" })).toBeVisible();
    const good = JSON.stringify({ format: "mugalim-test", version: 1, test: content });
    for (const [text, message] of [
      ["Просто текст", "Это не файл теста Mugalim AI."], ["", "Файл пустой или повреждён."], [good.slice(0, -50), "Файл пустой или повреждён."],
      [good.replace('"version":1', '"version":9'), "Файл сделан в другой версии сайта."], ["x".repeat(2_000_001), "Файл слишком большой"],
    ]) {
      await choose(page, good);
      await expect(page.getByRole("button", { name: "Создать тест", exact: true })).toBeVisible();
      await expect(alertText(page)).toHaveCount(0);
      await choose(page, text);
      await expect(alertText(page)).toContainText(message);
      await expect(page.getByRole("button", { name: "Создать тест", exact: true })).toHaveCount(0);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    }
    expect(imports).toEqual([]);
  });
}

test("markup in a file stays text", async ({ page }) => {
  await signIn(page);
  await openFilePage(page);
  await choose(page, JSON.stringify({ format: "mugalim-test", version: 1, test: { ...content, title: "<img src=x onerror=alert(1)>" } }));
  await expect(page.getByRole("heading", { name: "<img src=x onerror=alert(1)>" })).toBeVisible();
  await expect(page.locator("img[src=x]")).toHaveCount(0);
});

test("unsaved edits are saved first and are in the file; cancelling or a broken question gives no file", async ({ page }) => {
  const { saves } = await signIn(page);
  await page.goto(`/tests/${OWN}`);
  let downloads = 0;
  page.on("download", () => { downloads += 1; });
  const wording = page.getByLabel("Формулировка").first();
  await wording.fill("Новая формулировка");
  page.once("dialog", dialog => { expect(dialog.message()).toContain("Несохранённые изменения сначала сохранятся."); void dialog.dismiss(); });
  await give(page).click();
  expect(saves).toEqual([]);
  page.on("dialog", dialog => void dialog.accept());
  await wording.fill("");
  await give(page).click();
  await expect(alertText(page).filter({ hasText: "Исправьте отмеченные вопросы в варианте «Вариант A»" })).toBeVisible();
  expect([saves.length, downloads]).toEqual([0, 0]);
  await wording.fill("Новая формулировка");
  const [file] = await Promise.all([page.waitForEvent("download"), give(page).click()]);
  expect(JSON.parse(readFileSync(await file.path(), "utf8")).test.variants["Variant A"].questions[0].question).toBe("Новая формулировка");
  expect(saves).toHaveLength(1);
  await expect(page.getByText("Все изменения сохранены")).toBeVisible();
});

test("source material, essay notes and older links are mentioned next to the answers", async ({ page }) => {
  await signIn(page);
  const essay = { ...base, id: "e1", type: "essay", question: "Напишите эссе", correct_answer: "Моя заметка", criteria: [{ name: "Тема", points: 5 }] };
  const shared = { ...content, variants: { "Variant A": { ...variant("A"), questions: [...variant("A").questions, essay], sources: [{ label: "план.pdf" }], source_text: "Материал" } } };
  await page.route(`**/api/tests/${OWN}`, route => route.fulfill({ json: { test: { ...shared, id: OWN, owner_id: teacher.id, status: "published", created_at: "2026-10-20T10:00:00Z" } } }));
  await page.route(`**/api/tests/${OWN}/share`, route => route.fulfill({ json: { links: [{ id: "l1", token: "k", url: "https://example.test/s/k", variant_name: "Variant A", class_id: null, is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z", outdated: 1 }] } }));
  await page.goto(`/tests/${OWN}`);
  const asked: string[] = [];
  page.on("dialog", dialog => { asked.push(dialog.message()); void dialog.accept(); });
  await page.getByLabel("Формулировка").first().fill("Новая формулировка");
  const [file] = await Promise.all([page.waitForEvent("download"), give(page).click()]);
  expect(asked).toEqual(["Скачать тест файлом для другого учителя? В файле есть правильные ответы: отправляйте его только учителю, не ученикам. В файл также попадут исходный материал (текст, название, ссылка) и ваши заметки к эссе. Несохранённые изменения сначала сохранятся."]);
  expect(readFileSync(await file.path(), "utf8")).toMatch(/Моя заметка.*план\.pdf.*Материал/);
  await expect(page.locator(".success")).toContainText("Файл скачан. В нём есть правильные ответы");
  await expect(page.locator(".success")).toContainText("Ссылки, созданные раньше, открывают старую версию теста: посмотрите вкладку «Поделиться».");
});
