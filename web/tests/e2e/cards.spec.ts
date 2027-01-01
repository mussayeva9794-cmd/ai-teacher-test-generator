import { expect, test, type Page } from "@playwright/test";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// The question cards against mocked APIs (placeholder e2e build), as in crossword.spec.ts.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ serviceWorkers: "block" });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const q = (type: string, question: string, extra: object = {}) => ({ type, question, correct_answer: "", explanation: "", skill_tag: "", ...extra });
const variant = (...questions: object[]) => ({ title: "", instructions: "", questions: questions.map((question, i) => ({ id: `q${i + 1}`, ...question })) });
const capitals = (count: number) => variant(...Array.from({ length: count }, (_, i) => q("short_answer", `Страна ${i + 1}?`, { correct_answer: `Столица ${i + 1}` })));

const mixed = {
  "Variant A": variant(
    q("multiple_choice", "Чему равна производная функции $f(x) = \\frac{x^2 + 1}{x - 1}$ при $x = 2$?", { options: ["$-1$", "$\\frac{1}{2}$", "$0$", "$\\sqrt{3}$"], correct_answer: "$-1$" }),
    q("multiple_select", "Какие из этих рек протекают по территории Казахстана?", { options: ["Иртыш", "Сырдарья", "Волга", "Или"], correct_answers: ["Иртыш", "Сырдарья", "Или"] }),
    q("true_false", "Каспийское море — самое большое озеро мира.", { options: ["Верно", "Неверно"], correct_answer: "Верно" }),
    q("short_answer", "Столица Казахстана", { correct_answer: "Астана" }),
    q("matching", "Назовите автора произведения", { pairs: [{ left: "«Путь Абая»", right: "Мухтар Ауэзов" }, { left: "«Война и мир»", right: "Лев Толстой" }, { left: "«Кобланды-батыр»", right: "Народный эпос" }] }),
    q("ordering", "Стадии развития бабочки", { items: ["Яйцо", "Гусеница", "Куколка", "Взрослая бабочка"] }),
    q("problem", "Поезд идёт {t} ч со скоростью {v} км/ч. Какой путь он пройдёт?", { variables: [{ name: "t", min: 2, max: 9 }, { name: "v", min: 50, max: 90 }], formula: "t * v", unit: "км" }),
    q("essay", "Моя любимая книга", { criteria: [{ name: "Содержание", points: 5 }] }),
  ),
  "Variant B": variant(q("essay", "Моя семья", { criteria: [{ name: "Содержание", points: 5 }] }), q("dictation", "Диктант", { dictation_mode: "text", correct_answer: "Наступила осень." })),
};
const LONG = "Қазақстан Республикасының әлеуметтік-экономикалық дамуындағы индустрияландыру бағдарламаларының маңыздылығын түсіндіріңіз. ";
const extreme = { "Variant A": variant(
  q("multiple_choice", LONG.repeat(3).trim(), { options: Array.from({ length: 5 }, (_, i) => `${i + 1}) қанағаттандырылмағандықтарыңыздан, электрокардиографиялық зерттеулердің нәтижелері`), correct_answer: "1) қанағаттандырылмағандықтарыңыздан, электрокардиографиялық зерттеулердің нәтижелері" }),
  q("short_answer", "Қанағаттандырылмағандықтарыңыздандармысыз", { correct_answer: LONG.repeat(8).trim() }),
  q("short_answer", LONG.repeat(20).trim(), { correct_answer: "Иә" }),
  q("short_answer", "Қысқа сұрақ", { correct_answer: "$\\left(\\frac{\\sqrt{x^2+1}}{\\frac{a+b}{c}}\\right)^2 = \\begin{cases} x^2 + y^2, & x > 0 \\\\ \\frac{1}{x}, & x < 0 \\\\ 0, & x = 0 \\end{cases}$" }),
  q("short_answer", LONG.repeat(60).trim(), { correct_answer: "Иә" }),
  q("short_answer", "ы".repeat(80), { correct_answer: `https://example.kz/${"sabak".repeat(20)}` }),
  q("short_answer", `$\\frac{${"a + b + ".repeat(20)}c}{2}$`, { correct_answer: "1" }),
) };

async function openCards(page: Page, variants: Record<string, unknown>, language = "russian", title = "Повторение за четверть, 7 класс") {
  await page.addInitScript(([key, value]) => { window.localStorage.setItem(key, value); window.print = () => { document.title = "printed"; }; }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", owner_id: teacher.id, title, topic: "", language, grade_level: "7", status: "draft", created_at: "2026-10-20T10:00:00Z", variants } } }));
  await page.goto("/tests/t1/print");
  await page.getByRole("link", { name: "Карточки для повторения" }).click();
  await expect(page).toHaveURL(/\/tests\/t1\/print\/cards$/);
  await expect(page.getByRole("status")).not.toBeEmpty();
  await page.evaluate(() => document.fonts.ready);
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const save = (name: string) => process.env.SHOTS && `${process.env.SHOTS}/${name}.pdf`;
const sheets = (page: Page) => page.locator(".card-sheet");
const folded = (page: Page) => page.getByLabel("С одной стороны листа: карточка складывается пополам");

/** Lines of text on each PDF page with their places in mm from its left and top edges. */
async function pdfPages(page: Page, options: Parameters<Page["pdf"]>[0] = { preferCSSPageSize: true }) {
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf(options)), verbosity: 0 }).promise;
  return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => {
    const sheet = await pdf.getPage(i + 1);
    const [width, height] = sheet.view.slice(2).map(points => points / 72 * 25.4);
    const items: { text: string; x: number; y: number; end: number }[] = [];
    for (const item of (await sheet.getTextContent()).items) if ("str" in item && item.str) {
      const [x, y, end] = [item.transform[4] / 72 * 25.4, height - item.transform[5] / 72 * 25.4, (item.transform[4] + item.width) / 72 * 25.4];
      const last = items.at(-1);
      if (last && Math.abs(last.y - y) < 0.1 && x - last.end < 2) { last.text += item.str; last.end = end; } else items.push({ text: item.str, x, y, end });
    }
    return { items, text: items.map(item => item.text).join(" "), width };
  }));
}
/** What is printed outside its card, or lies over its edge. */
const spills = (page: Page) => sheets(page).locator(".card-face").evaluateAll(faces => faces.flatMap(face => {
  const card = face.getBoundingClientRect();
  return [...face.querySelectorAll("small, p, li, .katex-html *")].filter(part => !part.closest(".hide-tail")).filter(part => {
    const box = part.getBoundingClientRect();
    return box.width && box.height && (box.left < card.left - 1 || box.right > card.right + 1 || box.top < card.top - 1 || box.bottom > card.bottom + 1 || part.matches("p, li") && part.scrollWidth > part.clientWidth + 1);
  }).map(part => `${face.textContent?.slice(0, 20)}: ${part.textContent?.slice(0, 40)}`);
}));

test("the teacher opens the cards from the print page; questions in front, answers mirrored behind", async ({ page }) => {
  await openCards(page, mixed);
  await expect(sheets(page)).toHaveCount(4);
  const faces = (at: number) => sheets(page).nth(at).locator("> *").evaluateAll(cells => cells.map(cell => cell.querySelector("small")?.textContent ?? ""));
  // 9 cards: six questions and three pairs. The essay is left out, and the teacher is told.
  expect(await faces(0)).toEqual(["1", "2", "3", "4", "5.1", "5.2", "5.3", "6"].map(n => `Вопрос ${n}`));
  expect(await faces(1)).toEqual(["2", "1", "4", "3", "5.2", "5.1", "6", "5.3"].map(n => `Ответ на вопрос ${n}`));
  expect(await faces(2)).toEqual(["Вопрос 7", ""]);
  expect(await faces(3)).toEqual(["", "Ответ на вопрос 7"]);
  await expect(page.getByRole("status")).toContainText("Карточек: 9. Листов бумаги: 2.");
  await expect(page.getByRole("status")).toContainText("Не вошли диктанты и эссе: 1 (№ 8).");
  await expect(sheets(page).nth(0).getByRole("article").nth(1)).toContainText("Выберите все правильные ответы.");
  await expect(sheets(page).nth(1).getByRole("article").nth(0)).toContainText("А) Иртыш; Б) Сырдарья; Г) Или");
  await expect(sheets(page).nth(1).getByRole("article").nth(5)).toContainText("Б) Мухтар Ауэзов");
  // The front of a pair shows all the choices and marks none.
  await expect(sheets(page).nth(0).getByRole("article").nth(4).getByRole("listitem")).toHaveText(["А) Лев Толстой", "Б) Мухтар Ауэзов", "В) Народный эпос"]);
  // No answer is on a page of questions.
  await expect(sheets(page).nth(0).locator(".card-back")).toHaveCount(0);
  expect(await spills(page)).toEqual([]);
  await shot(page, "two-sided-1280");

  await folded(page).check();
  await expect(sheets(page)).toHaveCount(3);
  expect((await faces(0)).slice(0, 4)).toEqual(["Вопрос 1", "Ответ на вопрос 1", "Вопрос 2", "Ответ на вопрос 2"]);
  await expect(page.getByRole("status")).toContainText("Листов бумаги: 3.");
  expect(await spills(page)).toEqual([]);
  await shot(page, "folded-1280");
  await page.getByRole("button", { name: "Печать / PDF" }).click();
  await expect(page).toHaveTitle("printed");
  await page.getByRole("link", { name: "К печати теста" }).click();
  await expect(page).toHaveURL(/\/tests\/t1\/print$/);
});

test("a variant without suitable questions says why and offers nothing to print", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openCards(page, mixed);
  await page.getByLabel("Вариант B").check();
  await expect(page.getByRole("status")).toContainText("В этом варианте нет вопросов для карточек.");
  await expect(page.getByRole("status")).toContainText("Не вошли диктанты и эссе: 2 (№ 1, 2).");
  await expect(sheets(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Печать / PDF" })).toHaveCount(0);
  await shot(page, "empty-390");
  await page.getByLabel("Вариант A").check();
  await expect(sheets(page)).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, "two-sided-390");
});

test("very long Kazakh texts and tall formulas are never cut off: smaller letters, then larger cards, then a clear note", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openCards(page, extreme, "kazakh", "Төтенше ұзын сұрақтар");
  await expect(page.getByRole("status")).toContainText("Карточек: 5.");
  await expect(page.getByRole("status")).toContainText("они на последних листах: № 1, 2, 3.");
  await expect(page.getByRole("status")).toContainText("не помещается даже на самую крупную: 2 (№ 5, 7).");
  for (const way of ["two-sided", "folded"]) {
    if (way === "folded") await folded(page).check();
    // Every word that the test has is on the cards.
    await expect(sheets(page).getByText(LONG.repeat(20).trim(), { exact: true })).toHaveCount(1);
    expect(await spills(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await shot(page, `extreme-${way}-360`);
    await page.emulateMedia({ media: "print" });
    expect(await spills(page)).toEqual([]);
    const pages = await pdfPages(page, { preferCSSPageSize: true, path: save(`extreme-${way}`) });
    expect(pages).toHaveLength(await sheets(page).count());
    await page.emulateMedia({ media: null });
  }
});

/** The card at each place: question numbers on the front must be exactly where the mirrored answers are on the back. */
async function checkPaper(pages: Awaited<ReturnType<typeof pdfPages>>, count: number, where: string) {
  expect(pages, where).toHaveLength(Math.ceil(count / 8) * 2);
  const found: number[] = [];
  for (let i = 0; i < pages.length; i += 2) {
    const labels = (at: number, word: string) => pages[at].items.flatMap(item => { const number = new RegExp(`^${word} (\\d+)$`).exec(item.text)?.[1]; return number ? [{ ...item, number: Number(number) }] : []; });
    const fronts = labels(i, "Вопрос");
    const backs = labels(i + 1, "Ответ на вопрос");
    expect(fronts.length, where).toBe(Math.min(8, count - i * 4));
    expect(backs.length, where).toBe(fronts.length);
    for (const front of fronts) {
      const back = backs.find(({ number }) => number === front.number)!;
      expect(Math.abs(back.y - front.y), where).toBeLessThan(0.2);
      // Each label starts at the left edge of its card: a card at x of width w has its back at paper - x - w.
      const [left, right] = [front.x, back.x].sort((a, b) => a - b);
      const width = (right - left) || 0;
      expect(width, `${where}: the two columns`).toBeGreaterThan(70);
      const edge = width * 4.7 / 97.5;
      expect(Math.abs((front.x - edge) + width + (back.x - edge) - pages[i].width), where).toBeLessThan(0.8);
      found.push(front.number);
    }
    expect(pages[i].text, where).not.toMatch(/Столица|Печать/);
  }
  expect(found.sort((a, b) => a - b), where).toEqual(Array.from({ length: count }, (_, i) => i + 1));
}

test("on A4 every answer lies exactly behind its question, without empty pages, for full and partly filled sheets", async ({ page }) => {
  await openCards(page, { "Variant A": capitals(8), "Variant B": capitals(13), "Variant C": capitals(1) });
  for (const [name, count] of [["A", 8], ["B", 13], ["C", 1]] as const) {
    await page.getByLabel(`Вариант ${name}`).check();
    await expect(page.getByRole("status")).toContainText(`Карточек: ${count}.`);
    await checkPaper(await pdfPages(page), count, name);
  }
  await folded(page).check();
  await page.getByLabel("Вариант B").check();
  expect((await pdfPages(page)).map(({ items }) => items.filter(({ text }) => text.startsWith("Вопрос")).length)).toEqual([4, 4, 4, 1]);
  await page.emulateMedia({ media: "print" });
  // Lines only, no backgrounds; the cut lines are on the side with the questions.
  expect(await sheets(page).first().locator(".card-face").evaluateAll(faces => faces.slice(0, 2).map(face => [getComputedStyle(face).borderTopStyle, getComputedStyle(face).borderLeftStyle]))).toEqual([["dashed", "dashed"], ["dashed", "dotted"]]);
});

// Safari on iPhone and iPad may ignore the page rules and keep its own margins and paper (as in awards.spec.ts).
for (const safari of [false, true]) test(`without the page rules the grid stays whole and the sides still match${safari ? ", with the size for Safari" : ""}`, async ({ page }) => {
  let changed = 0;
  await page.route("**/*.css", async route => {
    const response = await route.fetch();
    let css = (await response.text()).replace(/@page[^{]*\{[^}]*\}/g, () => { changed += 1; return ""; }).replace(/page:award;?/g, () => { changed += 1; return ""; });
    if (safari) css = css.replace(/@supports \(font: ?-apple-system-body\)/g, () => { changed += 1; return "@supports (display:block)"; });
    await route.fulfill({ response, body: css });
  });
  await openCards(page, { "Variant A": capitals(13), "Variant B": mixed["Variant A"] });
  await expect(sheets(page)).toHaveCount(4);
  expect(changed).toBeGreaterThanOrEqual(safari ? 4 : 3);
  for (const [format, side, top] of [["A4", 15, 15], ["A4", 15, 6], ["A4", 6, 15], ["A4", 0, 0], ["Letter", 6, 6], ["Letter", 15, 15]] as const) {
    const margin = { left: `${side}mm`, right: `${side}mm`, top: `${top}mm`, bottom: `${top}mm` };
    await page.getByLabel("Вариант A").check();
    await checkPaper(await pdfPages(page, { format, margin }), 13, `${format} ${side} ${top}`);
    await page.getByLabel("Вариант B").check();
    for (const way of ["С двух сторон листа", "С одной стороны листа"]) {
      await page.getByLabel(way).check();
      const count = await sheets(page).count();
      const name = `${safari ? "safari" : "no-page-rules"}-${count === 4 ? "two-sided" : "folded"}-${format}-${side}-${top}`;
      const pages = await pdfPages(page, { format, margin, path: save(name) });
      expect(pages, name).toHaveLength(count);
      for (const { text } of pages) expect(text, name).toMatch(/Вопрос|Ответ на вопрос/);
    }
    await page.getByLabel("С двух сторон листа").check();
  }
});

test("only the owner's own request opens the cards: a refusal shows no questions", async ({ page }) => {
  await openCards(page, mixed);
  await page.unroute("**/api/tests/t1");
  await page.route("**/api/tests/t1", route => route.fulfill({ status: 404, json: { error: "Test not found." } }));
  await page.reload();
  await expect(page.locator(".panel")).not.toContainText("Загру");
  await expect(page.locator(".card-face")).toHaveCount(0);
});

test("the normal A4 files", async ({ page }) => {
  await openCards(page, mixed);
  const first = await pdfPages(page, { preferCSSPageSize: true, path: save("A4-two-sided") });
  expect(first).toHaveLength(4);
  await folded(page).check();
  expect(await pdfPages(page, { preferCSSPageSize: true, path: save("A4-folded") })).toHaveLength(3);
});
