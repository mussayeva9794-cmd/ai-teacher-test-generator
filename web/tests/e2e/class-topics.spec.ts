import { expect, test, type Page } from "@playwright/test";

// Topics to repeat over all tests of a class, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };
const names = ["Әбдірахманова Іңкәр", "Жұмабекұлы Нұрсұлтан", "Қасымжомартова Гүлдана", "Мұхамедғалиева Ақбота", "Нұрмағамбетова Әйгерім", "Өтегенов Ерасыл", "Сейітжаппарқызы Томирис"];
const topic = (name: string, percent: number, weak: string[] = [], extra = {}) => ({ name, percent, tests: 3, answers: 84, students: 28, weak, ...extra });
const empty = { works: 6, topics: [], fine: [], few: [], minStudents: 3, unscored: 0, unlabelled: false, fullMarks: false, truncated: false };
const long = "Бөлімдері әртүрлі жай бөлшектерді қосу және азайту, ортақ бөлімге келтірудің тиімді тәсілдері";
const full = {
  ...empty, topics: [topic(long, 34, names), topic("Пайыздар", 52, names.slice(0, 2)), ...Array.from({ length: 10 }, (_, i) => topic(`Тақырып ${i + 1}`, 53 + i, names.slice(0, 1)))],
  fine: [topic("Масштаб", 54), topic("Жай сандар", 88)],
  few: [topic("Теріс сандар", 20, [names[0]], { tests: 1, answers: 4, students: 2 })], unscored: 7, unlabelled: true,
};

async function openTopics(page: Page, reply: object, { width = 1280, status = 200, locale = "ru" } = {}) {
  await page.setViewportSize({ width, height: 844 });
  await page.context().addCookies([{ name: "mugalim_lang", value: locale, domain: "127.0.0.1", path: "/" }]);
  await page.addInitScript(([key, value]) => {
    window.localStorage.setItem(key, value);
    window.print = () => { document.title = "printed"; };
  }, [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: teacher }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [{ id: "c1", name: "7А", is_active: true, created_at: "2026-09-01T00:00:00Z", web_class_members: [] }] } }));
  const asked: string[] = [];
  await page.route(/\/api\/classes\/c1\/progress/, route => { asked.push(new URL(route.request().url()).search); return route.fulfill({ status, json: reply }); });
  await page.goto("/classes");
  const button = page.locator(".topic-groups button[aria-expanded]");
  await expect(button).toBeVisible();
  expect(asked, "nothing is loaded before the teacher asks").toEqual([]);
  await button.click();
  await expect.poll(() => asked).toEqual(["?topics=1"]);
}

test("the weakest topics come first with their data and the students to help", async ({ page }) => {
  await openTopics(page, full);
  const items = page.locator(".topic-groups .item-stat");
  await expect(items).toHaveCount(10);
  await expect(items.first()).toContainText("Результат класса: 34% (тестов: 3, ответов: 84, учеников: 28)");
  // A long list of names opens on request, a short one is there at once.
  await expect(items.first().getByText(names[6])).toBeHidden();
  await items.first().getByText("Меньше половины баллов: 7 из 28").click();
  await expect(items.first().getByText(names[6])).toBeVisible();
  await expect(items.nth(1)).toContainText(`${names[0]}, ${names[1]}`);
  await page.getByRole("button", { name: "Показать все темы (12)" }).click();
  await expect(items).toHaveCount(12);

  // Strong topics are not offered for revision, yet their figures are there.
  const fine = page.locator("details", { hasText: "Темы, где меньше половины баллов не набрал никто: 2" });
  await expect(fine.getByRole("listitem")).toHaveText(["Масштаб: 54% (тестов: 3, ответов: 84, учеников: 28)", "Жай сандар: 88% (тестов: 3, ответов: 84, учеников: 28)"]);
  await expect(items.filter({ hasText: "Масштаб" })).toHaveCount(0);
  await expect(page.getByText("Хорошая новость")).toHaveCount(0);

  // Too little data is kept apart and never called weak.
  const few = page.locator("details", { hasText: "Мало данных (1)" });
  await expect(few.getByRole("listitem")).toBeHidden();
  await few.locator("summary").click();
  await expect(few.getByRole("listitem")).toHaveText("Теріс сандар (тестов: 1, ответов: 4, учеников: 2)");
  await expect(few).toContainText("не меньше 10 ответов и не меньше 3 учеников");
  await expect(page.getByText("Не учтены ответы без отдельной оценки: 7.")).toBeVisible();
  await expect(page.getByText("Вопросы без указанной темы здесь не учтены.")).toBeVisible();

  await page.getByRole("button", { name: "Скрыть темы" }).click();
  await expect(items).toHaveCount(0);
});

test("on paper every topic has its students, and the page comes back afterwards", async ({ page }) => {
  await openTopics(page, full);
  await page.getByRole("button", { name: "Распечатать темы" }).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".progress-paper");
  await expect(page.locator("h1")).toBeHidden();
  await expect(paper).toContainText(/7А · Темы для повторения · \d\d\.\d\d\.\d{4}/);
  await expect(paper.locator(".item-stat")).toHaveCount(12);
  await expect(paper.getByText(names[6])).toBeVisible();
  await expect(paper).toContainText("Мало данных: Теріс сандар.");
  await expect(paper.getByRole("listitem")).toHaveText([/^Масштаб: 54%/, /^Жай сандар: 88%/]);
  // The notes under the list are no larger or paler than the list.
  const look = (text: string) => paper.getByText(text).evaluate(element => [getComputedStyle(element).fontSize, getComputedStyle(element).color]);
  expect(await look("Не учтены ответы")).toEqual(await look("Масштаб"));
  await page.emulateMedia({ media: "screen" });
  await page.keyboard.press("Escape");
  await expect(paper).toHaveCount(0);
});

test("when nobody needs a topic again, the page and the paper say so", async ({ page }) => {
  await openTopics(page, { ...empty, fine: full.fine });
  await expect(page.getByText("Хорошая новость: тем для повторения сейчас нет.")).toBeVisible();
  await expect(page.getByText("Масштаб: 54%")).toBeVisible();
  await expect(page.locator(".topic-groups .item-stat")).toHaveCount(0);
  await page.getByRole("button", { name: "Распечатать темы" }).click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".progress-paper")).toContainText(/Хорошая новость.*Масштаб: 54%/);
  const pdf = (await page.pdf({ format: "A4" })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b/g), "no empty page after a short list").toHaveLength(1);
});

test("nothing to show is said plainly", async ({ page }) => {
  await openTopics(page, { ...empty, works: 0 });
  await expect(page.getByText("Этот класс ещё не писал ваших тестов.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Распечатать темы" })).toHaveCount(0);
});

test("works without topics, and topics with little data only", async ({ page }) => {
  await openTopics(page, { ...empty, unlabelled: true });
  await expect(page.getByText("В сданных работах пока нет оценённых ответов с указанной темой.")).toBeVisible();
  await page.getByRole("button", { name: "Скрыть темы" }).click();
  await page.unroute(/\/api\/classes\/c1\/progress/);
  await page.route(/\/api\/classes\/c1\/progress/, route => route.fulfill({ json: { ...empty, few: full.few } }));
  await page.getByRole("button", { name: "Темы для повторения" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Теріс сандар" })).toBeVisible();
});

test("a failed load is an error, not an empty list", async ({ page }) => {
  await openTopics(page, { error: "Could not load results." }, { status: 503 });
  await expect(page.locator(".topic-groups .error[role=alert]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Темы для повторения" })).toBeEnabled();
});

for (const width of [360, 1280]) test(`long Kazakh topics and names fit at ${width}px`, async ({ page }) => {
  await openTopics(page, full, { width, locale: "kk" });
  await page.locator(".topic-groups .item-stat summary").first().click();
  await expect(page.getByText(long)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

const change = (kind: string, before: number, after: number) => ({ change: { kind, before, after, from: "2026-09-12T08:00:00Z", to: "2026-10-10T08:00:00Z" } });
const changed = {
  ...empty, few: full.few,
  topics: [topic(long, 34, names, change("better", 20, 48)), topic("Проценты", 52, names.slice(0, 2), change("worse", 70, 41)), topic("Дроби", 55, names.slice(0, 1), change("same", 52, 58)), topic("Углы", 56, names.slice(0, 1), change("unsure", 40, 65)), topic("Площадь", 57, names.slice(0, 1))],
  fine: [topic("Масштаб", 64, [], change("better", 45, 83)), topic("Простые числа", 88)],
};
const dates = (before: number, after: number) => `было ${before}% (12.09.2026), стало ${after}% (10.10.2026)`;

test("a topic in several tests says in words how it changed, and what got better comes first", async ({ page }) => {
  await openTopics(page, changed);
  const items = page.locator(".topic-groups .item-stat");
  await expect(items.nth(0)).toContainText(`Стало лучше: ${dates(20, 48)}`);
  await expect(items.nth(1)).toContainText(`Стало хуже: ${dates(70, 41)}`);
  await expect(items.nth(2)).toContainText(`Почти без изменений: ${dates(52, 58)}`);
  await expect(items.nth(3)).toContainText(`В этих двух тестах мало ответов, судить об изменении рано: ${dates(40, 65)}`);
  await expect(items.nth(4)).not.toContainText("было");
  // The combined result stays where it was.
  await expect(items.nth(0)).toContainText("Результат класса: 34%");
  const better = page.locator("details", { hasText: "Что стало лучше (2)" });
  await expect(better.getByRole("listitem")).toHaveText(["Масштаб: было 45%, стало 83%", `${long}: было 20%, стало 48%`]);
  await expect(page.locator("details", { hasText: "не набрал никто: 2" }).getByRole("listitem")).toHaveText([/^Масштаб: 64%.*Стало лучше: было 45%/, /учеников: 28\)$/]);
  await expect(page.getByText("Учтены только ученики, которые писали оба теста. Тесты, где по теме много ответов без отдельной оценки, не сравниваются.")).toBeVisible();
});

test("the changes are on paper too", async ({ page }) => {
  await openTopics(page, changed);
  await page.getByRole("button", { name: "Распечатать темы" }).click();
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".progress-paper");
  await expect(paper.getByText("Что стало лучше (2)")).toBeVisible();
  await expect(paper.getByText("Масштаб: было 45%, стало 83%")).toBeVisible();
  await expect(paper.getByText(`Стало хуже: ${dates(70, 41)}`)).toBeVisible();
  await expect(paper.getByText("Учтены только ученики")).toBeVisible();
  const space = await paper.locator("ul").first().evaluate(list => list.nextElementSibling!.getBoundingClientRect().top - list.getBoundingClientRect().bottom);
  expect(space, "the list stands apart from the first topic").toBeGreaterThan(10);
});

test("without comparable tests nothing is said about changes", async ({ page }) => {
  await openTopics(page, full);
  await expect(page.locator(".topic-groups .item-stat").first()).toBeVisible();
  await expect(page.getByText(/Что стало лучше|Учтены только ученики|стало \d/)).toHaveCount(0);
});

for (const locale of ["ru", "kk", "en"]) test(`changes fit a phone in ${locale}`, async ({ page }) => {
  await openTopics(page, changed, { width: 360, locale });
  await expect(page.locator(".topic-groups .item-stat").nth(3)).toContainText("65%");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
