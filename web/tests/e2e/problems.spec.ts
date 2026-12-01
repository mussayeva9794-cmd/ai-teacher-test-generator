import { expect, test } from "@playwright/test";

// Math and physics problems for a student: a formula in the text, a number
// answer and a formula answer, against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const authKey = () => `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
const session = (user: object) => JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
const student = { id: "student-1", aud: "authenticated", role: "authenticated", email: "s@example.com", app_metadata: { provider: "google" }, user_metadata: { display_name: "Ученик" }, created_at: "2026-10-01T00:00:00Z" };
const TOKEN = "problem-token";

test("a student reads a formula, types a number and a formula answer", async ({ page }) => {
  const drafts: { answers: Record<string, unknown> }[] = [];
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [authKey(), session(student)]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: student }));
  await page.route(url => url.pathname === `/api/share/${TOKEN}`, route => route.fulfill({ json: {
    submitted: false, title: "Физика", topic: "Движение", variant_name: "Variant A",
    variant: { instructions: "", questions: [
      { id: "p1", type: "problem", question: "Тело едет 12 м/с в течение 8 с. Найдите путь $s = v t$.", unit: "м", answer_kind: "number", skill_tag: "" },
      { id: "p2", type: "problem", question: "Упростите: 2x + 3x", answer_kind: "expression", skill_tag: "" },
    ] },
    settings: { one_question_at_a_time: false, reveal_score: true },
    answers: {}, closes_at: null, saved_at: new Date().toISOString(), expired: false, server_now: new Date().toISOString(),
  } }));
  await page.route(`**/api/share/${TOKEN}/draft`, async route => {
    drafts.push(route.request().postDataJSON());
    await route.fulfill({ json: { saved_at: new Date().toISOString() } });
  });
  await page.goto(`/s/${TOKEN}`);
  // The $...$ part is drawn as a formula, not shown as raw dollar signs.
  await expect(page.locator(".question-title .katex").first()).toBeVisible();
  await expect(page.getByText("$s = v t$")).toHaveCount(0);

  const number = page.locator(".problem-answer input");
  await expect(number).toBeVisible();
  await number.fill("96");
  await expect.poll(() => drafts.at(-1)?.answers?.p1).toBe("96");

  // The formula field loads on demand.
  const field = page.locator("math-field");
  await expect(field).toBeVisible();
  await page.waitForFunction(() => Boolean(customElements.get("math-field")));
  await field.click();
  await page.waitForTimeout(400); // the field hands focus to its inner editor a moment later
  await page.keyboard.type("5x");
  await expect.poll(() => drafts.at(-1)?.answers?.p2).toBe("5x");
});

const TEST_ID = "44444444-4444-4444-8444-444444444444";
const teacher = { id: "teacher-1", aud: "authenticated", role: "authenticated", email: "t@example.com", app_metadata: {}, user_metadata: { display_name: "Учитель" }, created_at: "2026-10-01T00:00:00Z" };

test("a teacher sets the numbers and the formula and sees a sample", async ({ page }) => {
  const problem = { id: "p1", type: "problem", question: "Тело едет {v} м/с в течение {t} с. Найдите путь $s = v t$.", correct_answer: "", explanation: "", skill_tag: "",
    variables: [{ name: "v", min: 5, max: 20, step: 1 }, { name: "t", min: 2, max: 10, step: 2 }], formula: "v*t", unit: "м", tolerance: 1, answer_kind: "number" };
  const variant = { title: "Физика", instructions: "", questions: [problem] };
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [authKey(), session(teacher)]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  await page.route(`**/api/tests/${TEST_ID}`, route => route.fulfill({ json: { test: {
    id: TEST_ID, owner_id: teacher.id, title: "Физика", topic: "Движение", language: "russian", grade_level: "", status: "draft", created_at: "2026-10-20T10:00:00Z",
    variants: { "Variant A": variant, "Variant B": variant, "Variant C": variant, "Variant D": variant },
  } } }));
  await page.route(`**/api/tests/${TEST_ID}/share`, route => route.fulfill({ json: { links: [] } }));
  await page.route("**/api/classes", route => route.fulfill({ json: { classes: [] } }));
  await page.goto(`/tests/${TEST_ID}`);

  const sample = page.locator(".panel.soft", { hasText: "Пример для одного ученика" });
  await expect(sample).toBeVisible();
  // The sample has real numbers in place of {v} and {t}, and the right answer.
  await expect(sample).not.toContainText("{v}");
  await expect(sample.locator(".katex").first()).toBeVisible();
  const [, v, t] = (await sample.innerText()).match(/Тело едет (\d+) м\/с в течение (\d+) с/)!.map(Number);
  await expect(sample).toContainText(`Ответ: ${v * t} м`);

  // A formula that cannot be calculated is reported and the sample goes away.
  await page.getByLabel("Формула ответа").fill("v*q");
  await expect(page.getByRole("status").filter({ hasText: "Формулу ответа не удаётся посчитать" })).toBeVisible();
  await expect(sample).toHaveCount(0);
});

test("the helper solves a problem step by step for a teacher", async ({ page }) => {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [authKey(), session(teacher)]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: teacher }));
  let sent: { problem?: string; language?: string } = {};
  await page.route("**/api/solve", async route => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { steps: ["Путь равен $s = v t$.", "Подставляем: 12 * 8 = 96."], answer: "96 м" } });
  });
  await page.goto("/solve");
  await page.getByLabel("Условие задачи").fill("Тело ехало 12 м/с 8 с. Найдите путь.");
  await page.getByRole("button", { name: "Решить" }).click();
  await expect(page.getByText("Подставляем: 12 * 8 = 96.")).toBeVisible();
  await expect(page.getByText("96 м")).toBeVisible();
  expect(sent).toEqual({ problem: "Тело ехало 12 м/с 8 с. Найдите путь.", language: "russian" });
});
