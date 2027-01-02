import { parseSettings } from "./assessment";

export type MyAttemptRow = { id: string; test_id: string; link_id: string; percentage: number | null; submitted_at: string };
export type MyTestRow = { id: string; title: string; topic: string | null; status: string };
export type MyLinkRow = { id: string; token: string; settings: unknown; is_active: boolean; class_id?: string | null };

/** One submitted test as the student sees it in "My tests". */
export type MyAttempt = {
  id: string;
  title: string;
  topic: string | null;
  submitted_at: string;
  // "hidden": the teacher chose not to show scores; "pending": the teacher still has to check it.
  score: { state: "shown"; percentage: number } | { state: "pending" | "hidden" };
  // The test link again, where the teacher allowed it, shows the answers; null once the link is closed.
  href: string | null;
  // Opening it shows the answers: the link the attempt came through was created with the review.
  review: boolean;
};

/**
 * Shapes a student's own attempts for display. A score is shown only where
 * the link the attempt came through reveals scores, as on the test page.
 * `canOpen` says whether the test page would still let this student in
 * (class still active and the student still on its roster, email list).
 */
export function myAttempts(
  attempts: MyAttemptRow[], tests: MyTestRow[], links: MyLinkRow[], canOpen: (link: MyLinkRow) => boolean = () => true,
): MyAttempt[] {
  const testById = new Map(tests.map((test) => [test.id, test]));
  const linkById = new Map(links.map((link) => [link.id, link]));
  return attempts.flatMap((attempt) => {
    const test = testById.get(attempt.test_id);
    if (!test) return [];
    const link = linkById.get(attempt.link_id);
    const settings = link && parseSettings(link.settings);
    const score: MyAttempt["score"] = !settings?.reveal_score ? { state: "hidden" }
      : attempt.percentage === null ? { state: "pending" } : { state: "shown", percentage: Number(attempt.percentage) };
    const open = Boolean(link?.is_active && test.status === "published" && canOpen(link));
    return [{
      id: attempt.id, title: test.title, topic: test.topic, submitted_at: attempt.submitted_at, score,
      href: open && link ? `/s/${encodeURIComponent(link.token)}` : null,
      review: open && Boolean(settings?.reveal_answers),
    }];
  });
}
