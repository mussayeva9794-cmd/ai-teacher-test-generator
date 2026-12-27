import type { MyAttempt } from "./my-attempts";

/** /api/my/attempts returns at most this many of the newest attempts (MAX_SHOWN there). */
export const MY_ATTEMPTS_LIMIT = 200;
const RECENT = 5;
const REVISIT = 3;
const REVISIT_BELOW = 70;
// What "Duplicate" adds to a test's title (COPY_WORD in the duplicate route).
const COPY_MARK = /(\s*\((копия|көшірме|copy)\))+\s*$/i;

export type MyResult = Pick<MyAttempt, "id" | "title" | "topic" | "href"> & { percentage: number };
export type MySummary = {
  submitted: number;
  // Submitted, but the score is hidden or still being checked: only the number of such tests is used.
  uncounted: number;
  // Older tests may exist beyond what the list holds.
  capped: boolean;
  average: number;
  best: number;
  // Oldest to newest.
  recent: MyResult[];
  // Lowest first.
  revisit: MyResult[];
};

/** What "My tests" (newest first) says about the student's own visible scores; null while there are fewer than two. */
export function mySummary(attempts: MyAttempt[]): MySummary | null {
  const shown = attempts.flatMap(({ id, title, topic, href, score }): MyResult[] =>
    score.state === "shown" && Number.isFinite(score.percentage) ? [{ id, title, topic, href, percentage: score.percentage }] : []);
  if (shown.length < 2) return null;
  const percentages = shown.map((result) => result.percentage);
  const best = Math.max(...percentages);
  const lowest = Math.min(...percentages);
  const mean = percentages.reduce((sum, percentage) => sum + percentage, 0) / shown.length;
  // A student has one attempt per test, but a teacher may give a copy of the test
  // as another try: of works with the same title
  // (apart from the copy mark) and topic only the newest decides.
  const latest = new Map<string, MyResult>();
  for (const result of shown) {
    const key = JSON.stringify([result.title.replace(COPY_MARK, "").trim(), result.topic?.trim() || ""]);
    if (!latest.has(key)) latest.set(key, result);
  }
  return {
    submitted: attempts.length,
    uncounted: attempts.length - shown.length,
    capped: attempts.length >= MY_ATTEMPTS_LIMIT,
    // Two decimals, like the results themselves; never outside their range, and 100 only when every result is 100.
    average: Math.max(lowest, Math.min(Math.round(mean * 100) / 100, best, lowest < 100 ? 99.99 : 100)),
    best,
    recent: shown.slice(0, RECENT).reverse(),
    revisit: [...latest.values()].filter((result) => result.percentage < REVISIT_BELOW)
      .sort((a, b) => a.percentage - b.percentage).slice(0, REVISIT),
  };
}
