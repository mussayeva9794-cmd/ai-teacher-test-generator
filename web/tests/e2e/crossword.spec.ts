import { expect, test, type Page } from "@playwright/test";

// The crossword page against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ serviceWorkers: "block" });

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
type Item = [question: string, answer: string, options?: string[]];
const variant = (letter: string, items: Item[]) => ({ title: "", instructions: "", questions: items.map(([question, correct_answer, options], i) => (
  { id: `${letter}${i + 1}`, type: options ? "multiple_choice" : "short_answer", question, correct_answer, options, explanation: "", skill_tag: "" })) });

const biology = {
  "Variant A": variant("A", [
    ["Процесс, при котором зелёные растения на свету образуют органические вещества", "фотосинтез"],
    ["Наука о живой природе", "Биология", ["Биология", "Физика", "Химия", "География"]],
    ["Мельчайшая структурная единица живого организма", "Клетка"],
    ["Часть клетки, в которой хранится наследственная информация", "Ядро"],
    ["Подземный орган растения", "Корень", ["Стебель", "Корень", "Лист", "Цветок"]],
    ["Что из перечисленного относится к грибам?", "Дрожжи", ["Дрожжи", "Мох", "Папоротник", "Ель"]],
    ["Сколько камер в сердце человека?", "4"],
  ]),
  "Variant B": variant("B", [
    ["Зелёный пигмент растений", "Хлорофилл"],
    ["Орган, по которому вода поднимается от корня к листьям", "Стебель"],
    ["Группа клеток, сходных по строению и функции", "Ткань"],
    ["Орган, который гонит кровь по сосудам", "Сердце"],
    ["Газ, который растения выделяют на свету", "Кислород", ["Кислород", "Азот", "Водород", "Гелий"]],
    ["Наука о живой природе", "Биология"],
  ]),
  "Variant C": variant("C", [["Орган размножения цветкового растения", "Цветок"], ["Орган дыхания рыб", "Жабры"], ["Наука о растениях", "Ботаника"], ["Наследственная изменчивость, при которой изменяется ген", "Мутация"]]),
};
const history = { "Variant A": variant("A", [
  ["Қазақстанның елордасы", "Астана"], ["Қазақ хандығының негізін Жәнібекпен бірге қалаған хан", "Керей"], ["«Абай жолы» романының авторы", "Әуезов"],
  ["Қой жүнінен басып жасалатын төсеніш", "Киіз"], ["Қазақтың ұлттық ішекті аспабы", "Домбыра"], ["Киіз үйдің төбесіндегі шеңбер бөлігі", "Шаңырақ"],
  ["Жеті жарғыны қабылдаған хан", "Тәуке"], ["Көктемгі мереке", "Наурыз"], ["Халық ақындарының сөз сайысы", "Айтыс"], ["Бүркітпен аң аулайтын адам", "Құсбегі"],
]) };

async function openTest(page: Page, variants: Record<string, unknown>, language = "russian", title = "Клетка и растения, 6 класс") {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: { id: "t1", owner_id: teacher.id, title, topic: "", language, grade_level: "6", status: "draft", created_at: "2026-10-20T10:00:00Z", variants } } }));
  await page.goto("/tests/t1/print");
  await expect(page.locator(".print-sheet").first()).toBeVisible();
  await shot(page, `print-page-${page.viewportSize()!.width}`);
  await page.getByRole("link", { name: "Кроссворд из ответов" }).click();
  await expect(page).toHaveURL(/\/tests\/t1\/print\/crossword$/);
}
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };

test("the teacher opens the crossword from the print page, removes a word and prints it with the key", async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { document.title = "printed"; }; });
  await openTest(page, biology);
  const words = page.getByRole("group", { name: "Слова и подсказки" }).getByRole("checkbox");
  // 15 different answers: not the number or the repeated question. The one that needs its options comes last, without a tick.
  await expect(words).toHaveCount(15);
  await expect(words.last()).toHaveAccessibleName(/^ДРОЖЖИ/);
  for (const [i, word] of (await words.all()).entries()) await expect(word).toBeChecked({ checked: i < 14 });
  const sheets = page.locator(".print-sheet");
  await expect(sheets).toHaveCount(2);
  const [student, key] = [sheets.first(), sheets.last()];
  await expect(student.locator(".print-fields span")).toHaveText(["Фамилия, имя: ", "Класс: ", "Дата: "]);
  await expect(student.getByRole("heading", { level: 2 })).toHaveText(["По горизонтали", "По вертикали"]);
  await expect(student.getByText("Подземный орган растения (6 букв)")).toBeVisible();
  await expect(student.getByRole("img", { name: /^Сетка кроссворда\. .*Слов: 14/ })).toBeVisible();
  // The student's page has numbers only; the key has the letters and the same words.
  await expect(student.locator(".letter")).toHaveCount(0);
  await expect(student).not.toContainText("ФОТОСИНТЕЗ");
  await expect(key.locator("li", { hasText: "ФОТОСИНТЕЗ" })).toHaveCount(1);
  expect(await key.locator(".letter").count()).toBe(await student.locator("rect").count());

  await page.getByRole("checkbox", { name: /^ФОТОСИНТЕЗ/ }).uncheck();
  await expect(page.locator(".print-sheet li")).toHaveCount(26);
  await expect(key).not.toContainText("ФОТОСИНТЕЗ");
  await page.getByRole("checkbox", { name: /^ФОТОСИНТЕЗ/ }).check();
  await expect(page.locator(".print-sheet li")).toHaveCount(28);

  // The teacher finds the clue good enough.
  await expect(key).not.toContainText("ДРОЖЖИ");
  await words.last().check();
  await expect(key).toContainText("ДРОЖЖИ");
  await expect(student.getByText("Что из перечисленного относится к грибам? (6 букв)")).toBeVisible();
  await words.last().uncheck();
  await expect(page.locator(".print-sheet li")).toHaveCount(28);

  await page.getByLabel("Добавить лист ответов для учителя").uncheck();
  await expect(sheets).toHaveCount(1);
  await page.getByRole("button", { name: "Печать / PDF" }).click();
  await expect(page).toHaveTitle("printed");
  await page.getByRole("link", { name: "К печати теста" }).click();
  await expect(page).toHaveURL(/\/tests\/t1\/print$/);
});

test("on paper only the crossword and its key are left, each grid whole on its page", async ({ page }) => {
  await openTest(page, biology);
  await expect(page.locator(".print-sheet")).toHaveCount(2);
  await shot(page, "ru-1280");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.locator(".topbar")).toBeHidden();
  expect(await page.locator(".print-sheet").first().evaluate(sheet => getComputedStyle(sheet).breakAfter)).toBe("page");
  const pdf = await page.pdf({ format: "A4", path: process.env.SHOTS && `${process.env.SHOTS}/ru.pdf` });
  expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)).toHaveLength(2);
});

test("a Kazakh test gives a Kazakh sheet, and a phone needs no sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openTest(page, history, "kazakh", "Қазақстан тарихы мен мәдениеті");
  const student = page.locator(".print-sheet").first();
  await expect(student.getByRole("heading", { level: 2 })).toHaveText(["Көлденеңінен", "Тігінен"]);
  await expect(student.getByText("Қазақстанның елордасы (6 әріп)")).toBeVisible();
  await expect(page.locator(".print-sheet").last().locator("li", { hasText: "ӘУЕЗОВ" })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await shot(page, "kk-360");
  if (process.env.SHOTS) await page.pdf({ format: "A4", path: `${process.env.SHOTS}/kk.pdf` });
});

test("with too few words the page says what is needed instead of showing a poor crossword", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openTest(page, { "Variant A": variant("A", [["Наука о живой природе", "Биология"], ["Сколько будет 2 + 2?", "4"]]) });
  await expect(page.getByRole("status")).toContainText("Подходящих слов в тесте: 1, а для кроссворда нужно не меньше 5.");
  await expect(page.locator(".print-sheet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Печать / PDF" })).toHaveCount(0);
  await shot(page, "few-360");
});

test("words that cannot cross the others are named, and unticking too many hides the sheet", async ({ page }) => {
  await openTest(page, { "Variant A": variant("A", [["Столица Франции", "Париж"], ["Река в Париже", "Сена"], ["Столица России", "Москва"], ["Столица Казахстана", "Астана"], ["Столица Италии", "Рим"], ["Capital of Great Britain", "London"]]) });
  await expect(page.getByRole("status")).toHaveText("Не вошли в кроссворд: LONDON. Для них не нашлось места, где они пересекаются с другим словом.");
  await expect(page.locator(".print-sheet").first().locator("li")).toHaveCount(5);
  await page.getByRole("checkbox", { name: /^РИМ/ }).uncheck();
  await expect(page.getByRole("status")).toContainText("Удалось соединить слов: 4, а нужно не меньше 5.");
  await expect(page.locator(".print-sheet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Печать / PDF" })).toBeDisabled();
});

test("a big test still fits: every grid is inside its A4 page", async ({ page }) => {
  const roots = ["МОЛОКО", "КАРТИНА", "СОЛНЦЕ", "ПЕРЕМЕНА", "ДОРОГА", "УЧИТЕЛЬ", "ТЕТРАДЬ", "АЛГЕБРА", "ГЕОМЕТРИЯ", "ИСТОРИЯ", "ГЛАГОЛ", "НАРЕЧИЕ", "МЕСТОИМЕНИЕ", "ПРИЧАСТИЕ", "СКАЗУЕМОЕ", "ПОДЛЕЖАЩЕЕ", "ОКОНЧАНИЕ", "СУФФИКС", "ПРИСТАВКА", "КОРЕНЬ", "ВУЛКАН", "ОКЕАН", "МАТЕРИК", "ЭКВАТОР", "ПОЛЮС", "ШИРОТА", "ДОЛГОТА", "КОМПАС", "МАСШТАБ", "АТМОСФЕРА", "РЕКА", "ОЗЕРО", "ПУСТЫНЯ", "СТЕПЬ", "ТАЙГА", "ТУНДРА", "КЛИМАТ", "ВЕТЕР", "ОБЛАКО", "ТУМАН"];
  await openTest(page, { "Variant A": variant("A", roots.map((word, i) => [`Определение понятия номер ${i + 1} из учебника, которое занимает на листе не одну, а две строки`, word])) }, "russian", "Большая контрольная работа по всем предметам за первое полугодие ".repeat(2).trim());
  await expect(page.locator(".print-sheet")).toHaveCount(2);
  await page.setViewportSize({ width: 688, height: 1017 }); // A4 inside 14 mm margins
  await page.emulateMedia({ media: "print" });
  const place = await page.locator(".print-sheet").first().evaluate(sheet => { const top = sheet.getBoundingClientRect().top; const box = sheet.querySelector("svg")!.getBoundingClientRect(); return { right: box.right, bottom: box.bottom - top }; });
  expect(place.right).toBeLessThanOrEqual(688);
  expect(place.bottom).toBeLessThanOrEqual(1017);
  if (process.env.SHOTS) await page.pdf({ format: "A4", path: `${process.env.SHOTS}/big.pdf` });
  await page.emulateMedia({ media: "screen" });
  await page.setViewportSize({ width: 360, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await shot(page, "big-360");
});

test("unsure words alone are offered in the list with the request to tick more", async ({ page }) => {
  await openTest(page, { "Variant A": variant("A", [["Спутник Земли", "Луна"], ...["Алтын", "Калий", "Натрий", "Магний", "Аргон"].map((word, i): Item => [`Что из перечисленного подходит к описанию ${"абвгд"[i]}?`, word])]) });
  await expect(page.getByRole("status")).toContainText("Удалось соединить слов: 1, а нужно не меньше 5. Отметьте больше слов");
  const words = page.getByRole("group", { name: "Слова и подсказки" }).getByRole("checkbox");
  await expect(words).toHaveCount(6);
  await expect(page.locator(".print-sheet")).toHaveCount(0);
  for (const word of await words.all()) await word.check();
  await expect(page.getByRole("status")).toHaveText("");
  await expect(page.locator(".print-sheet").first().locator("li")).toHaveCount(6);
});
