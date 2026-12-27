import { expect, test, type Page } from "@playwright/test";

// The student's own results above "My tests", against mocked APIs (placeholder e2e build).
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
test.skip(!supabaseUrl.includes("e2e-test"), "requires a build with the placeholder e2e Supabase URL");

const student = { id: "student-1", aud: "authenticated", role: "authenticated", email: "s@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-10-01T00:00:00Z" };
const longTitle = `Обыкновенные дроби и ${"оченьдлинноеслово".repeat(6)}`;
const work = (id: string, title: string, score: object, href: string | null = `/s/${id}`) => ({ id, title, topic: "Математика", submitted_at: "2026-10-01T10:00:00Z", score, href });
const shown = (percentage: number) => ({ state: "shown", percentage });

async function openMy(page: Page, attempts: object[]) {
  await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [
    `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`,
    JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: student }),
  ]);
  await page.route(`${supabaseUrl}/**`, route => route.fulfill({ json: student }));
  await page.route("**/api/my/attempts", route => route.fulfill({ json: { attempts } }));
  await page.goto("/my");
}

test("a student sees their own results and what to revisit, without hidden scores", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openMy(page, [
    work("w5", "Проценты", { state: "hidden" }), work("w4", "Уравнения", shown(90)), work("w3", longTitle, shown(45.5)),
    work("w2", "Диктант", { state: "pending" }), work("w1", "Степени", shown(60), null),
  ]);
  const panel = page.getByRole("region", { name: "Мои результаты" });
  await expect(panel.locator("dd")).toHaveText(["5", "65.17%", "90%"]);
  await expect(panel.getByText("посчитаны без 2 тестов")).toBeVisible();
  await expect(panel.locator("ol li")).toHaveText([/Степени 60%/, /45\.5%/, /Уравнения 90%/]);
  await expect(panel.locator("ul li")).toHaveText([/45\.5%/, /Степени 60%/]);
  // Only a test whose link still opens is a link, the same one as in the list.
  await expect(panel.getByRole("link")).toHaveCount(1);
  await expect(panel.getByRole("link", { name: longTitle })).toHaveAttribute("href", "/s/w3");
  await expect(panel).not.toContainText(/Проценты|Диктант/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("ordinary words stay whole in the cards and very long ones do not widen the page", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "mugalim_lang", value: "kk", url: baseURL! }]);
  await page.setViewportSize({ width: 360, height: 780 });
  const endless = "ұзақсөз".repeat(20);
  await openMy(page, [
    work("w4", "Теңдеулер", { state: "hidden" }), work("w3", "Бөлшектер", { state: "pending" }),
    { ...work("w2", endless, { state: "hidden" }), topic: endless }, work("w1", "Дәрежелер", shown(60)), work("w0", "Сандар", shown(50)),
  ]);
  const topics = page.locator(".my-list .eyebrow").filter({ hasText: "Математика" });
  await expect(topics).toHaveCount(4);
  await expect(page.locator(".my-list .pill").first()).toHaveText("Нәтижені мұғалім жасырған");
  const lines = await topics.evaluateAll(nodes => nodes.map(node => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size;
  }));
  expect(lines).toEqual([1, 1, 1, 1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  // A one-line link to revisit is still a full-size touch target.
  const link = page.getByRole("region", { name: "Менің нәтижелерім" }).getByRole("link", { name: "Сандар" });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("with fewer than two visible scores there is only the list", async ({ page }) => {
  await openMy(page, [work("w2", "Уравнения", shown(40)), work("w1", "Проценты", { state: "hidden" })]);
  await expect(page.getByRole("heading", { name: "Уравнения" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Мои результаты" })).toHaveCount(0);
  await expect(page.getByText("Стоит повторить")).toHaveCount(0);
});
