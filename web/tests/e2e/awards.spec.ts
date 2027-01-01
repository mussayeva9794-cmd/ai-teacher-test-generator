import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// The certificates against mocked Supabase Auth and API routes (as in result-slips.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ timezoneId: "Asia/Almaty" });

const TEST_ID = "11111111-1111-4111-8111-111111111111";
const LONG_NAME = "Нұрмұхаммедәліұлы Әбдірахманғазы Сейітқұрманұлы";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "teacher@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const question = { id: "q1", type: "multiple_choice", question: "1 + 1?", options: ["2", "3"], correct_answer: "2", explanation: "", skill_tag: "" };
const work = (id: string, student_name: string, percentage: number | null, link_id = "l1") => ({
  id: `a-${id}`, link_id, student_id: id, student_name, student_email: student_name.includes("@") ? null : `${id}@school.kz`, variant_name: "Variant A", percentage, answers: {}, submitted_at: "2026-10-24T09:30:00Z", integrity: null,
  result: { requires_manual_review: percentage === null, per_question: [{ id: "q1", skill_tag: "", score: 1, requires_manual_review: percentage === null }] },
});
const works = [work("s1", "Ким Виктор", 90), work("s2", LONG_NAME, 95), work("s3", "Әбенова Іңкәр", 90), work("s4", "Ұзақ Ая", 72.5, "l2"), work("s5", "Болат Али", 40, "l2"), work("s6", "Иванова Анна", null), work("s7", "Ноль Нил", 0)];
const classes = ["7А", "7Б"].map(id => ({ id, name: id, is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: [] }));
const link = (id: string, class_id: string) => ({ id, token: id, url: `https://example.test/s/${id}`, variant_name: "Variant A", class_id, is_active: true, settings: {}, created_at: "2026-10-21T10:00:00Z" });

async function openAwards(page: Page, { width = 1280, rows = works, title = "Дроби", language = "russian", fail = false, user = teacher } = {}) {
  const state = { fail };
  await page.clock.setFixedTime(new Date("2026-10-26T05:00:00Z"));
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Date.parse("2026-10-26T06:00:00Z") / 1000, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: { id: TEST_ID, owner_id: user.id, title, topic: "", language, grade_level: "", status: "published", created_at: "2026-10-20T10:00:00Z", variants: { "Variant A": { title, instructions: "", questions: [question] } } } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [link("l1", "7А"), link("l2", "7Б")] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes } }));
  await page.route(`**/api/tests/${TEST_ID}/attempts?**`, route => route.request().url().includes("all=true") && state.fail
    ? route.fulfill({ status: 503, json: { error: "down" } })
    : route.fulfill({ json: { attempts: rows, summary: { count: rows.length, graded_count: rows.length - 1, pending_review: 1, average: 64.58 }, page: 0, page_size: 50, total_pages: 1, has_more: false } }));
  await page.goto(`/tests/${TEST_ID}?tab=results`);
  await page.getByRole("button", { name: "Грамоты" }).click();
  return state;
}
const view = (page: Page) => page.getByRole("dialog", { name: "Грамоты" });
const awards = (page: Page) => view(page).getByRole("article");
const names = (page: Page) => awards(page).getByRole("heading", { level: 2 });
async function pdfPages(page: Page, options: Parameters<Page["pdf"]>[0] = { preferCSSPageSize: true }) {
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf(options)), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
    const sheet = await pdf.getPage(i + 1);
    const items = (await sheet.getTextContent()).items.flatMap(item => "str" in item ? [item] : []);
    const text = items.map(item => item.str).join(" ").replace(/\s+/g, " ");
    return { text, largest: Math.max(...items.map(item => item.height)), size: sheet.view.slice(2).map(Math.round) };
  }));
}
/** Nothing is cut off: every line lies inside the frame, and the blocks do not cover each other. */
const spills = (page: Page) => awards(page).evaluateAll(list => list.flatMap(award => {
  const frame = award.firstElementChild!.getBoundingClientRect();
  const blocks = [...award.querySelectorAll(".award-heading, h2, .award-text, .award-place, footer")];
  const wide = blocks.filter(block => block.scrollWidth > block.clientWidth + 1).map(block => `wide ${block.textContent}`);
  const boxes = blocks.map(block => block.getBoundingClientRect());
  return [...wide, ...boxes.flatMap((box, i) => box.top < (i ? boxes[i - 1].bottom : frame.top) - 1 || box.bottom > frame.bottom ? [`spills ${blocks[i].textContent}`] : [])];
}));

test("the first three places with a shared one, and the teacher drops and adds students", async ({ page }) => {
  await openAwards(page);
  await expect(names(page)).toHaveText([LONG_NAME, "Әбенова Іңкәр", "Ким Виктор", "Ұзақ Ая"]);
  await expect(awards(page).locator(".award-place")).toHaveText(["I место", "II место", "II место", "III место"]);
  const first = awards(page).first();
  await expect(first).toContainText("награждается за высокий результат в тесте «Дроби»");
  await expect(first).toContainText("26.10.2026");
  await expect(first).toContainText("Учитель");
  await expect(first).not.toContainText("%");
  await expect(view(page)).toContainText("Работ, которые ещё ждут вашей проверки: 1.");
  await expect(view(page).getByText("Грамот к печати: 4")).toBeVisible();

  await view(page).getByLabel("Ким Виктор").uncheck();
  await view(page).getByText("Добавить других учеников: 2").click();
  await view(page).getByLabel("Болат Али").check();
  await expect(names(page)).toHaveText([LONG_NAME, "Әбенова Іңкәр", "Ұзақ Ая", "Болат Али"]);
  // The one added by hand took no place among the first three.
  await expect(awards(page).last()).not.toContainText("место");
  await view(page).getByLabel("Печатать результат в процентах").check();
  await expect(awards(page).first()).toContainText("Результат: 95%");
  await expect(view(page)).not.toContainText("@school.kz");
});

test("everyone from a chosen percentage, without places", async ({ page }) => {
  await openAwards(page);
  await view(page).getByLabel("Все с результатом не ниже выбранного").check();
  const least = view(page).getByLabel("Наименьший результат, %");
  await expect(least).toHaveValue("85");
  await expect(names(page)).toHaveText([LONG_NAME, "Әбенова Іңкәр", "Ким Виктор"]);
  await expect(awards(page).locator(".award-place")).toHaveCount(0);
  await least.fill("40");
  await expect(names(page)).toHaveCount(5);
  await least.fill("100");
  await expect(view(page)).toContainText("Под это условие никто не подходит.");
  await expect(awards(page)).toHaveCount(0);
  await expect(view(page).getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
});

test("the places are counted again within one class", async ({ page }) => {
  await openAwards(page);
  await view(page).getByLabel("Класс или ссылка").selectOption("7Б");
  await expect(names(page)).toHaveText(["Ұзақ Ая", "Болат Али"]);
  await expect(awards(page).locator(".award-place")).toHaveText(["I место", "II место"]);
});

test("the words are the teacher's to change", async ({ page }) => {
  await openAwards(page);
  await view(page).getByLabel("Заголовок").fill("Диплом");
  await view(page).getByLabel("Текст после имени").fill("победитель школьной олимпиады");
  await view(page).getByLabel("Кто подписывает").fill("Директор школы");
  await view(page).getByLabel("Дата на грамоте").fill("октябрь 2026 г.");
  for (const text of ["Диплом", "победитель школьной олимпиады", "Директор школы", "октябрь 2026 г."]) await expect(awards(page).last()).toContainText(text);
  await expect(awards(page).last()).not.toContainText(/Грамота|Дроби|Учитель|26\.10/);
  // The signature is the same for every test, so this device remembers it; the rest belongs to one test.
  await view(page).getByRole("button", { name: "Закрыть" }).click();
  await page.getByRole("button", { name: "Грамоты" }).click();
  await expect(awards(page).last()).toContainText("Директор школы");
  await expect(awards(page).last()).toContainText("Грамота");
});

test("on a shared computer the signature stays with its account, also an emptied one", async ({ page, context }) => {
  await openAwards(page);
  await view(page).getByLabel("Кто подписывает").fill("Ахметова Д.");
  const colleague = await context.newPage();
  await openAwards(colleague, { user: { ...teacher, id: "teacher-2", email: "teacher2@example.com" } });
  const signer = view(colleague).getByLabel("Кто подписывает");
  await expect(signer).toHaveValue("Учитель");
  await signer.fill("");
  await colleague.getByRole("button", { name: "Закрыть" }).click();
  await colleague.getByRole("button", { name: "Грамоты" }).click();
  await expect(signer).toHaveValue("");
  await openAwards(page);
  await expect(view(page).getByLabel("Кто подписывает")).toHaveValue("Ахметова Д.");
});

test("nothing to print: no checked works, and a failed download that can be tried again", async ({ page }) => {
  const state = await openAwards(page, { rows: [work("s6", "Иванова Анна", null)], fail: true });
  await expect(view(page).getByRole("alert")).toBeVisible();
  state.fail = false;
  await view(page).getByRole("button", { name: "Обновить" }).click();
  await expect(view(page)).toContainText("Проверенных работ пока нет.");
  await expect(view(page).getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
});

test("on paper each certificate is one whole A4 page, without empty pages", async ({ page }) => {
  await openAwards(page, { language: "kazakh", rows: [...works, work("s8", "s8@school.kz", 99)] });
  await expect(view(page)).toContainText("не указано имя");
  await view(page).getByRole("button", { name: "Печать / PDF" }).click();
  await expect(page).toHaveTitle("printed");
  const pages = await pdfPages(page);
  expect(pages.map(({ size }) => size)).toEqual(Array(4).fill([595, 842]));
  expect(pages.map(({ text }) => /I+ орын/.exec(text)?.[0])).toEqual(["I орын", "II орын", "III орын", "III орын"]);
  for (const { text } of pages) {
    expect(text).toContain("«Дроби» тестінде жоғары нәтиже көрсеткені үшін марапатталады");
    expect(text).not.toMatch(/@|Печать|Закрыть|Кого наградить/);
  }
  // Full size: the heading has letters of 15 mm in the file, and the frame is as wide as the sheet without its edges.
  for (const { largest } of pages) expect(largest).toBeCloseTo(15 * 72 / 25.4, 0);
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.emulateMedia({ media: "print" });
  expect((await awards(page).first().locator("> div").boundingBox())!.width * 25.4 / 96).toBeCloseTo(188, 0);
  // Without background graphics only borders and text are left.
  const frame = await awards(page).first().locator("> div").evaluate(element => [getComputedStyle(element).borderTopStyle, getComputedStyle(element, "::before").borderTopStyle, getComputedStyle(element).backgroundImage]);
  expect(frame).toEqual(["solid", "solid", "none"]);
});

test("long names and words stay inside the frame, on a phone and on paper", async ({ page }) => {
  const title = "Қазақ хандығының құрылуы мен нығаюы, Қазақстанның әлеуметтік-экономикалық дамуы және мәдениеті ".repeat(2).slice(0, 180);
  await openAwards(page, { width: 360, title, language: "kazakh", rows: [work("s1", `${LONG_NAME} ${LONG_NAME} Ә`, 100), work("s2", "Ы".repeat(60), 90), work("s3", "Ким", 80), work("s4", LONG_NAME, 80)] });
  await expect(awards(page)).toHaveCount(4);
  expect(await view(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
  expect(await spills(page)).toEqual([]);
  await view(page).getByLabel("Заголовок").fill("Құттықтауқағазы ".repeat(4).slice(0, 50));
  await view(page).getByLabel("Кто подписывает").fill("№ 125 жалпы білім беретін мектебінің директоры ".repeat(3).slice(0, 120));
  await view(page).getByLabel("Текст после имени").fill("жоғары нәтиже көрсеткені үшін марапатталады ".repeat(8).slice(0, 300));
  await view(page).getByLabel("Печатать результат в процентах").check();
  expect(await spills(page)).toEqual([]);
  await page.emulateMedia({ media: "print" });
  expect(await spills(page)).toEqual([]);
  expect(await pdfPages(page)).toHaveLength(4);
});

// Safari on iPhone and iPad may ignore the page rules and keep its own margins and paper.
for (const safari of [false, true]) test(`without the page rules a certificate is still one whole page${safari ? ", with the size for Safari" : ""}`, async ({ page }, info) => {
  let changed = 0;
  await page.route("**/*.css", async route => {
    const response = await route.fetch();
    let css = (await response.text()).replace(/@page[^{]*\{[^}]*\}/g, () => { changed += 1; return ""; }).replace(/page:award;?/g, () => { changed += 1; return ""; });
    if (safari) css = css.replace(/@supports \(font: ?-apple-system-body\)/g, () => { changed += 1; return "@supports (display:block)"; });
    await route.fulfill({ response, body: css });
  });
  await openAwards(page, { language: "kazakh" });
  await expect(awards(page)).toHaveCount(4);
  // 2 page rules at least, the page name and, for Safari, its own size.
  expect(changed).toBeGreaterThanOrEqual(safari ? 4 : 3);
  for (const [format, side, top] of [["A4", 15, 15], ["A4", 15, 6], ["A4", 6, 15], ["A4", 0, 0], ["Letter", 6, 6], ["Letter", 15, 12]] as const) {
    const margin = { left: `${side}mm`, right: `${side}mm`, top: `${top}mm`, bottom: `${top}mm` };
    const file = info.outputPath(`${format}-${side}-${top}.pdf`);
    const pages = await pdfPages(page, { format, margin, path: file });
    expect(pages.map(({ text }) => /I+ орын/.exec(text)?.[0]), file).toEqual(["I орын", "II орын", "II орын", "III орын"]);
    for (const { text } of pages) expect(text, file).toMatch(/МАРАПАТ ҚАҒАЗЫ.*26\.10\.2026.*Мұғалім/);
    // The room inside the margins holds the whole frame, the sides too.
    const [width, height] = (format === "A4" ? [210, 297] : [215.9, 279.4]).map((length, i) => Math.floor((length - 2 * [side, top][i]) * 96 / 25.4));
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ media: "print" });
    const box = (await awards(page).first().boundingBox())!;
    expect(box.x, file).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, file).toBeLessThanOrEqual(width + 1);
    expect(box.height, file).toBeLessThanOrEqual(height);
    await page.emulateMedia({ media: null });
  }
});

test("the keyboard stays inside and Escape returns to the button", async ({ page }) => {
  await openAwards(page, { width: 390 });
  await expect(view(page)).toBeFocused();
  await view(page).getByLabel("Ким Виктор").focus();
  await page.keyboard.press("Escape");
  await expect(view(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Грамоты" })).toBeFocused();
});
