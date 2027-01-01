import { expect, test, type Page } from "@playwright/test";
import { li, p, r, wordParts, zip } from "../docx-zip.mjs";

// A ready test in a Word file on /create/own, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const TEST_ID = "66666666-6666-4666-8666-666666666666";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const level = (i: number, format: string, text: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const numbering = `<w:abstractNum w:abstractNumId="0">${level(0, "decimal", "%1.")}${level(1, "russianUpper", "%2)")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>`;
const body = li(r("Столица Казахстана?", "<w:b/>"), 1) + li("Алматы", 1, 1) + li(r("Астана", "<w:b/>"), 1, 1) + li("Шымкент", 1, 1) +
  li(`${r("Сколько будет 10")}${r("2", `<w:vertAlign w:val="superscript"/>`)}${r("?")}`, 1) + li("20", 1, 1) + li(r("100", `<w:highlight w:val="yellow"/>`), 1, 1);
const word = (content: string, name = "Повторение.docx") => ({ name, mimeType: "application/octet-stream", buffer: zip(wordParts(content, { numbering }), { descriptor: true }) });
const text = "1. Столица Казахстана?\nА) Алматы\n*Б) Астана\nВ) Шымкент\n\n2. Сколько будет 10²?\nА) 20\n*Б) 100";

const files: ReturnType<typeof word>[] = []; // what the next file dialogs get

async function open(page: Page) {
  files.length = 0;
  const requests: string[] = [], posts: Record<string, string>[] = [];
  const key = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  await page.addInitScript(([name, value]) => window.localStorage.setItem(name, value), [key, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher })]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests", route => { posts.push(route.request().postDataJSON()); return route.fulfill({ json: { id: TEST_ID } }); });
  // Listened to from the start: a listener added together with the key press may come too late for the dialog.
  page.on("filechooser", chooser => void chooser.setFiles(files.shift()!));
  await page.goto("/create/own");
  await expect(page.getByRole("button", { name: "Выйти" })).toBeVisible();
  page.on("request", request => { if (request.method() !== "GET") requests.push(request.url()); });
  return { requests, posts };
}

/** Chosen from the keyboard, as a teacher without a mouse would. */
async function choose(page: Page, file: ReturnType<typeof word>) {
  files.push(file);
  await page.getByRole("button", { name: "Загрузить файл Word" }).press("Enter");
  await expect.poll(() => files.length).toBe(0);
}
const field = (page: Page) => page.getByLabel("Текст с вопросами");
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("a Word file becomes recognised questions with the right answers, and then a test", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const { requests, posts } = await open(page);
  await choose(page, word(body));
  await expect(page.getByRole("status").filter({ hasText: "Текст из файла добавлен в поле ниже. Проверьте вопросы и ответы под ним." })).toBeVisible();
  await expect(field(page)).toHaveValue(text);
  const panel = page.locator(".paste-questions");
  await expect(panel.getByRole("status")).toHaveText("Распознано 2 вопроса.");
  await expect(panel.locator("ol ul li")).toHaveText(["Алматы", "Астана Правильный ответ", "Шымкент", "20", "100 Правильный ответ"]);
  await expect(page.getByLabel("Название")).toHaveValue("Повторение");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Создать тест", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(TEST_ID));
  expect(posts[0].text).toBe(text);
});

test("after an error the same file can be chosen again, and the text in the field stays", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByLabel("Название").fill("Мой тест");
  await field(page).fill("1. Мой вопрос?\n*A) да\nB) нет");
  const old = { ...word(""), name: "старый.doc", buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) };
  const alert = page.getByRole("alert").filter({ hasText: "Это файл старого формата .doc или файл с паролем." });
  for (let i = 0; i < 2; i += 1) {
    await choose(page, old);
    await expect(alert).toBeVisible();
  }
  await expect(field(page)).toHaveValue("1. Мой вопрос?\n*A) да\nB) нет");
  await choose(page, word(body + li(`${r("Найдите ")}<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>`, 1) + p("<w:r><w:drawing/></w:r>")));
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Не перенесено: рисунков — 1, формул и особых знаков — 1." })).toBeVisible();
  await expect(field(page)).toHaveValue(`1. Мой вопрос?\n*A) да\nB) нет\n\n${text}\n3. Найдите [формула]\n[рисунок]`);
  await expect(page.getByLabel("Название")).toHaveValue("Мой тест");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("files that cannot be read get plain advice", async ({ page }) => {
  await open(page);
  await choose(page, { ...word(""), name: "фото.jpg", buffer: Buffer.from("not a zip") });
  await expect(page.getByRole("alert").filter({ hasText: "это не документ Word (.docx) или он повреждён" })).toBeVisible();
  await choose(page, word(""));
  await expect(page.getByRole("alert").filter({ hasText: "В файле нет текста." })).toBeVisible();
  await choose(page, { ...word(""), buffer: zip({ "word/document.xml": "<w:document><w:body>" }) });
  await expect(page.getByRole("alert").filter({ hasText: "это не документ Word (.docx) или он повреждён" })).toBeVisible();
  await page.evaluate(() => { (window as { DecompressionStream?: unknown }).DecompressionStream = undefined; });
  await choose(page, word(body));
  await expect(page.getByRole("alert").filter({ hasText: "Этот браузер не может прочитать файл Word." })).toBeVisible();
  await expect(field(page)).toHaveValue("");
});

test("a test cannot be created while the file is being read, and the note goes with the text", async ({ page }) => {
  await open(page);
  await page.getByLabel("Название").fill("Мой тест");
  await field(page).fill("1. Мой вопрос?\n*A) да\nB) нет");
  const create = page.getByRole("button", { name: "Создать тест", exact: true });
  await expect(create).toBeEnabled();
  await page.evaluate(() => {
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () { await new Promise(resolve => { (window as { finish?: unknown }).finish = resolve; }); return read.call(this); };
  });
  await choose(page, word(body));
  await expect(page.getByRole("button", { name: "Загрузка..." })).toBeDisabled();
  await expect(create).toBeDisabled();
  await page.evaluate(() => (window as unknown as { finish: () => void }).finish());
  await expect(create).toBeEnabled();
  const note = page.getByRole("status").filter({ hasText: "Текст из файла добавлен в поле ниже." });
  await expect(note).toBeVisible();
  await field(page).fill("");
  await expect(note).toHaveCount(0);
  await field(page).fill("1. Другой вопрос?");
  await expect(note).toHaveCount(0);
});
