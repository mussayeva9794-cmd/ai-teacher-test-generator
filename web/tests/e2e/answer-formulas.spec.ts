import { expect, test, type Page } from "@playwright/test";

// Formulas in answer choices against mocked APIs (placeholder e2e build):
// drawn for the student and on paper, saved and sent as the original text.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");
test.use({ serviceWorkers: "block" });

const user = { id: "u1", aud: "authenticated", role: "authenticated", email: "u@example.com", app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик" }, created_at: "2026-10-01T00:00:00Z" };
const LONG = "$\\sqrt{x^{10}+2x^9+3x^8+4x^7+5x^6+6x^5+7x^4+8x^3+9x^2+10x+11}$";
const question = (id: string, type: string, text: string, more = {}) => ({ id, type, question: text, skill_tag: "", ...more });
const questions = [
  question("q1", "multiple_choice", "Производная $x^3$?", { options: ["$3x^2$", "$\\frac{1}{2}$", LONG, "от $5 до $10"] }),
  question("q2", "multiple_select", "Чему равно $2^2$?", { options: ["$\\sqrt{16}$", "$2+2$", "5"] }),
  question("q3", "ordering", "По возрастанию", { items: ["$2^3$", "$2^1$", "$2^2$"] }),
  question("q4", "matching", "Сопоставьте", { pairs: [{ left: "$\\frac{1}{4}$", right: "" }, { left: "половина", right: "" }], match_options: ["$\\int_0^1 x\\,dx$", "$0{,}5^2$"] }),
  question("q5", "matching", "Столицы", { pairs: [{ left: "Франция", right: "" }, { left: "Италия", right: "" }], match_options: ["Париж", "Рим"] }),
];

async function signIn(page: Page) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: user }));
}

test("a student sees formulas in the choices, and the original text is saved and sent", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page);
  const sent: Record<string, unknown>[] = [];
  const drafts: Record<string, unknown>[] = [];
  const now = () => new Date().toISOString();
  const review = [
    { id: "q1", question: questions[0].question, given: "$\\frac{1}{2}$", correct: "$3x^2$", score: 0, explanation: "Правило $x^n$.", checked: false },
    { id: "q3", question: questions[2].question, given: "$2^3$ → $2^1$ → $2^2$", correct: "$2^1$ → $2^2$ → $2^3$", score: 0, explanation: "", checked: false },
    { id: "typed", question: "Запишите", given: "$x^2$", correct: "$y^2$", score: 0, explanation: "", checked: false, typed: true },
  ];
  await page.route(url => url.pathname.startsWith("/api/"), route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/submit")) { sent.push(route.request().postDataJSON().answers); return route.fulfill({ json: { percentage: null, review } }); }
    if (path.endsWith("/draft")) { drafts.push(route.request().postDataJSON().answers); return route.fulfill({ json: { saved_at: now() } }); }
    return route.fulfill({ json: {
      submitted: false, title: "Степени", topic: "", variant_name: "Variant A", variant: { instructions: "", questions }, question_count: questions.length,
      settings: { one_question_at_a_time: false, reveal_score: false, strict_mode: false }, answers: {}, closes_at: null, saved_at: now(), server_now: now(),
    } });
  });
  await page.goto("/s/formula-token");
  const cards = page.locator("section.student-card");
  await expect(cards).toHaveCount(5);

  await expect(cards.nth(0).locator(".option .katex")).toHaveCount(3);
  await expect(cards.nth(1).locator(".option .katex")).toHaveCount(2);
  await expect(cards.nth(2).locator(".order-list li > span .katex")).toHaveCount(3);
  // Money is not a formula, and no formula is left as typed.
  await expect(cards.nth(0).locator(".option").nth(3)).toHaveText("от $5 до $10");
  expect((await page.locator("main").innerText()).replace("от $5 до $10", "")).not.toContain("$");

  // Named once and in readable signs; the keyboard works as before.
  await cards.nth(0).getByRole("radio", { name: "3x²", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(cards.nth(0).getByRole("radio", { name: "1/2", exact: true })).toBeChecked();
  await cards.nth(1).getByRole("checkbox", { name: "2+2", exact: true }).check();
  await cards.nth(1).locator(".option").first().locator(".katex").click();
  await cards.nth(2).getByRole("button", { name: "Поднять: 2¹", exact: true }).click();

  // The list of a matching question holds only text: letters lead to the drawn formulas above.
  await expect(cards.nth(3).locator(".match-list li")).toHaveText([/^А\)/, /^Б\)/]);
  await expect(cards.nth(3).locator(".match-list .katex, .match-left .katex")).toHaveCount(3);
  const quarter = cards.nth(3).getByRole("combobox", { name: "1/4", exact: true });
  await expect(quarter.locator("option")).toHaveText(["Выберите…", "А", "Б) 0,5²"]);
  await quarter.selectOption({ label: "Б) 0,5²" });
  await cards.nth(3).getByRole("combobox", { name: /^половина/ }).selectOption({ label: "А" });
  // Without formulas nothing changes.
  await expect(cards.nth(4).locator(".match-list, .katex")).toHaveCount(0);
  await expect(cards.nth(4).locator("select").first().locator("option")).toHaveText(["Выберите…", "Париж", "Рим"]);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  const expected = {
    q1: "$\\frac{1}{2}$", q2: ["$\\sqrt{16}$", "$2+2$"], q3: ["$2^1$", "$2^3$", "$2^2$"],
    q4: { "$\\frac{1}{4}$": "$0{,}5^2$", "половина": "$\\int_0^1 x\\,dx$" },
  };
  await expect.poll(() => drafts.at(-1)).toEqual(expected);
  await page.getByRole("button", { name: "Проверить и завершить" }).click();
  await page.getByRole("button", { name: "Да, отправить" }).click();
  const items = page.locator(".review-item");
  await expect(items).toHaveCount(3);
  expect(sent).toEqual([expected]);

  await expect(items.nth(0).locator(".katex")).toHaveCount(4);
  await expect(items.nth(1).locator(".katex")).toHaveCount(6);
  // Dollar signs the student typed are not a formula.
  await expect(items.nth(2)).toContainText("Ваш ответ: $x^2$");
  await expect(items.nth(2).locator(".katex")).toHaveCount(1);
  for (const n of [0, 1]) expect(await items.nth(n).innerText()).not.toContain("$");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("the printed test, its key and the answer sheet draw the formulas", async ({ page }) => {
  await signIn(page);
  const base = { explanation: "", skill_tag: "", correct_answer: "" };
  await page.route("**/api/tests/t1", route => route.fulfill({ json: { test: {
    id: "t1", owner_id: user.id, title: "Степени", topic: "", language: "russian", grade_level: "8", status: "draft", created_at: "2026-10-20T10:00:00Z",
    variants: { "Variant A": { title: "", instructions: "", questions: [
      { ...base, ...questions[0], correct_answer: "$3x^2$" },
      { ...base, ...questions[1], correct_answers: ["$\\sqrt{16}$", "$2+2$"] },
      { ...base, ...questions[2] },
      { ...base, ...questions[3], pairs: [{ left: "$\\frac{1}{4}$", right: "$0{,}5^2$" }, { left: "половина", right: "$\\int_0^1 x\\,dx$" }] },
      { ...base, id: "q6", type: "short_answer", question: "Корень?", correct_answer: "$\\sqrt{2}$" },
    ] } },
  } } }));
  await page.goto("/tests/t1/print");
  const sheet = page.locator(".print-sheet").first();
  await expect(sheet.locator(".print-options .katex")).toHaveCount(5);
  await expect(sheet.locator(".print-order .katex")).toHaveCount(3);
  await expect(sheet.locator(".print-match .katex")).toHaveCount(3);
  await expect(page.locator(".print-key .katex")).toHaveCount(4);
  await page.getByLabel("Добавить бланки ответов для учеников").check();
  await expect(page.locator(".answer-key em .katex")).toHaveCount(1);
  for (const text of await page.locator(".print-sheet").allInnerTexts()) expect(text.replace("от $5 до $10", "")).not.toContain("$");
  await page.emulateMedia({ media: "print" });
  // A long formula takes the whole width instead of running into the next column.
  const columns = (n: number) => sheet.locator(".print-options").nth(n).evaluate(list => getComputedStyle(list).gridTemplateColumns.split(" ").length);
  expect([await columns(0), await columns(1)]).toEqual([1, 2]);
  await expect(sheet.locator(".print-options .katex").first()).toBeVisible();
});
