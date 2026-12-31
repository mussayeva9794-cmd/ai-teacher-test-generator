import { expect, test, type Page } from "@playwright/test";

// Answering the mistakes again after submitting, against mocked APIs
// (same placeholder build as student-answers.spec.ts).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const user = { id: "student-1", aud: "authenticated", role: "authenticated", email: "student@example.com", app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик" }, created_at: "2026-10-01T00:00:00Z" };
const question = (id: string, type: string, text: string, more = {}) => ({ id, type, question: text, skill_tag: "", ...more });
const questions = [
  question("q1", "multiple_choice", "Столица Казахстана?", { options: ["Алматы", "Астана", "Шымкент"] }),
  question("q2", "multiple_select", "Отметьте простые числа", { options: ["2", "3", "4", "5"] }),
  question("q3", "problem", "Найдите путь.", { unit: "м", answer_kind: "number", tolerance: 1 }),
  question("q4", "essay", "Напишите эссе о семье.", {}),
];
const item = (id: number, given: string, correct: string, more = {}) => ({ id: `q${id}`, question: questions[id - 1].question, given, correct, score: 0, explanation: "", checked: false, ...more });
const review = [
  item(1, "Алматы", "Астана", { explanation: "Столица с 1997 года." }),
  item(2, "4", "5; 2; 3"),
  item(3, "90", "96 м"),
  item(4, "", "", { explanation: "Начните с плана." }),
];

async function open(page: Page, { submitted, revealed = true, strict = false }: { submitted: boolean; revealed?: boolean; strict?: boolean }) {
  const requests: string[] = [];
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
  const result = { percentage: null, ...(revealed ? { review } : {}) };
  let current = 0;
  const now = () => new Date().toISOString();
  await page.route(url => url.pathname.startsWith("/api/"), route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path.endsWith("/submit")) return route.fulfill({ json: result });
    if (path.endsWith("/draft")) return route.fulfill({ json: { saved_at: now() } });
    if (path.endsWith("/next")) return route.fulfill({ json: { ready: true, current_index: ++current, question: questions[current], question_started_at: now(), server_now: now() } });
    if (submitted) return route.fulfill({ json: { submitted: true, ...result } });
    return route.fulfill({ json: {
      submitted: false, title: "Повторение", topic: "", variant_name: "Variant A", variant: { instructions: "", questions: strict ? [questions[0]] : questions }, question_count: questions.length,
      settings: { one_question_at_a_time: strict, reveal_score: false, strict_mode: strict, leave_limit: null, question_seconds: 0 }, answers: {}, closes_at: null, saved_at: now(), server_now: now(),
      ...(strict ? { integrity: { leaves: 0, locked: false }, strict_progress: { current_index: 0, question_started_at: now(), finished: false } } : {}),
    } });
  });
  await page.goto("/s/retry-token");
  return requests;
}

async function submit(page: Page) {
  await page.getByRole("button", { name: "Проверить и завершить" }).click();
  await page.getByRole("button", { name: "Да, отправить" }).click();
}

test("the mistakes are answered again with feedback, counted honestly and repeated", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const requests = await open(page, { submitted: false });
  await expect(page.getByRole("heading", { name: "Повторение" })).toBeVisible();
  await submit(page);
  await page.getByRole("button", { name: "Мои ошибки (4)" }).click();
  await expect(page.getByText(/оценка за тест не изменится, ничего не сохраняется/)).toBeVisible();
  const cards = page.locator(".review-item");
  const check = (n: number) => cards.nth(n).getByRole("button", { name: "Проверить" });
  const status = (n: number) => cards.nth(n).getByRole("status");
  await expect(cards).toHaveCount(4);
  await expect(page.getByText("Теперь решено: 0 из 3")).toBeVisible();
  await expect(page.getByText("Проверяете сами, в счёт не входят: 1")).toBeVisible();
  const sent = requests.length;

  // Single choice, by keyboard only: nothing chosen, wrong, right.
  await check(0).focus();
  await page.keyboard.press("Enter");
  await expect(status(0)).toHaveText("Сначала дайте полный ответ.");
  await cards.nth(0).getByRole("radio", { name: "Шымкент" }).focus();
  await page.keyboard.press("Space");
  await expect(status(0)).toBeEmpty();
  await page.keyboard.press("Enter");
  await expect(status(0)).toHaveText(/Пока неверно/);
  await expect(page.getByText("Столица с 1997 года.")).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(cards.nth(0).getByRole("radio", { name: "Астана" })).toBeChecked();
  await check(0).focus();
  await page.keyboard.press("Enter");
  await expect(status(0)).toHaveText("Верно!");
  await expect(check(0)).toBeFocused();
  await expect(page.getByText("Столица с 1997 года.")).toBeVisible();
  await expect(page.getByText("Теперь решено: 1 из 3")).toBeVisible();

  // Several answers: the order of ticking does not matter, a missing one does.
  for (const option of ["5", "2"]) await cards.nth(1).getByRole("checkbox", { name: option }).check();
  await check(1).click();
  await expect(status(1)).toHaveText(/Пока неверно/);
  await cards.nth(1).getByRole("checkbox", { name: "3" }).check();
  await check(1).click();
  await expect(status(1)).toHaveText("Верно!");

  // A number, solved only after its answer was opened: it does not count.
  const repeat = page.getByRole("button", { name: "Повторить нерешённые (1)" });
  await expect(repeat).toHaveCount(0);
  await cards.nth(2).getByRole("button", { name: "Показать ответ" }).click();
  await cards.nth(2).getByRole("textbox").fill("96");
  await page.keyboard.press("Enter");
  await expect(status(2)).toHaveText(/В счёт не идёт/);
  await expect(page.getByText("Теперь решено: 2 из 3")).toBeVisible();

  // The essay keeps "think, then open".
  await expect(check(3)).toHaveCount(0);
  await cards.nth(3).getByRole("button", { name: "Показать ответ" }).click();
  await expect(page.getByText("Начните с плана.")).toBeVisible();
  for (const target of await page.locator(".answer-review button, .answer-review .option, .answer-review input:not([type=radio], [type=checkbox])").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await repeat.click();
  await expect(page.getByText(/^Это тренировка/)).toBeFocused();
  await expect(cards.locator(".eyebrow")).toHaveText(["Вопрос 3 из 4", "Вопрос 4 из 4"]);
  await expect(page.getByText("96 м")).toHaveCount(0);
  await cards.nth(0).getByRole("textbox").fill("96,2");
  await check(0).click();
  await expect(status(0)).toHaveText("Верно!");
  await expect(page.getByText("Теперь решено: 3 из 3")).toBeVisible();
  await expect(page.getByRole("button", { name: /Повторить/ })).toHaveCount(0);
  // Practice only: not one request since the review was opened.
  expect(requests).toHaveLength(sent);
});

test("a strict test keeps the earlier questions for practice", async ({ page }) => {
  await open(page, { submitted: false, strict: true });
  for (let n = 1; n < questions.length; n += 1) {
    await expect(page.getByText(questions[n - 1].question)).toBeVisible();
    await page.getByRole("button", { name: "Далее" }).click();
  }
  await expect(page.getByText(questions[3].question)).toBeVisible();
  await submit(page);
  await page.getByRole("button", { name: "Мои ошибки (4)" }).click();
  await expect(page.locator(".review-item").first().getByRole("radio")).toHaveCount(3);
});

test("a review opened later is practised from its texts", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, { submitted: true });
  await page.getByRole("button", { name: "Мои ошибки (4)" }).click();
  const cards = page.locator(".review-item");
  await cards.nth(0).getByRole("textbox").fill("Астона");
  await cards.nth(0).getByRole("button", { name: "Проверить" }).click();
  await expect(cards.nth(0).getByRole("status")).toHaveText(/Не совпало с ответом к тесту/);
  await cards.nth(0).getByRole("textbox").fill("астана");
  await cards.nth(0).getByRole("button", { name: "Проверить" }).click();
  await expect(cards.nth(0).getByRole("status")).toHaveText("Верно!");
  // Only the number is reminded of its unit, without naming it.
  const hint = "Число пишите вместе с единицей измерения, если она есть.";
  await expect(page.getByText(hint)).toHaveCount(1);
  await expect(cards.nth(2).getByRole("textbox")).toHaveAccessibleDescription(hint);
  await expect(cards.nth(0).getByRole("textbox")).toHaveAccessibleDescription("");
  // A list of several answers cannot be asked without its options.
  await expect(cards.nth(1).getByRole("button", { name: "Проверить" })).toHaveCount(0);
  await expect(cards.nth(1).getByRole("button", { name: "Показать ответ" })).toBeVisible();
});

test("without revealed answers there is no practice", async ({ page }) => {
  await open(page, { submitted: false, revealed: false });
  await expect(page.getByRole("heading", { name: "Повторение" })).toBeVisible();
  await submit(page);
  await expect(page.getByRole("link", { name: "Мои тесты" })).toBeVisible();
  await expect(page.locator(".answer-review")).toHaveCount(0);
});
