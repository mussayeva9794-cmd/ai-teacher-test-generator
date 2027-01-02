// Revision cards for a student: questions from the answer reviews they can already open, the mistakes first.
// The device keeps only which cards are known, never a question or an answer.
import type { ReviewItem } from "./assessment";
import type { MyAttempt } from "./my-attempts";
import { retryQuestion } from "./retry-mistakes";
import { hasSolution, isMistake } from "./review-mistakes";

export type RevisionCard = { id: string; test: Pick<MyAttempt, "id" | "title" | "submitted_at">; mistake: boolean; item: ReviewItem };
/** `hard` holds the cards sent back at least once in this round. */
export type RevisionRound = { queue: string[]; hard: string[]; total: number };

export const REVISION_TESTS = 12;
const AT_ONCE = 4;
const COMES_BACK_AFTER = 4;
const MAX_KNOWN = 2000;

/** Alphabetical, unless that is the very order of the key. */
function mixed(list: string[], key: string[]) {
  const [first, ...rest] = [...list].sort((a, b) => a.localeCompare(b));
  return [first, ...rest].join("\n") === key.join("\n") ? [...rest, first] : [first, ...rest];
}

/** The options a review still lets us show without giving the answer away. */
export function cardOptions(item: ReviewItem): string[][] {
  const question = retryQuestion(item);
  if (question?.type === "true_false") return [question.options!];
  if (question?.type === "ordering") return [mixed(question.items!, item.correct.split(" → "))];
  return question?.type === "matching"
    ? [question.pairs!.map(pair => pair.left), mixed(question.match_options!, item.correct.split("; ").map(pair => pair.split(" → ")[1]))] : [];
}

/** An order or pairs whose items cannot be told from the review, as when left unanswered: there would be nothing to put in order. */
const lacksItems = (item: ReviewItem) => !item.typed && item.correct.includes(" → ") && !cardOptions(item).length;

/** What can be revised in one review. A dictation is a text to write, and without an answer there is nothing to open. */
export const reviewCards = ({ id, title, submitted_at }: MyAttempt, review: ReviewItem[]): RevisionCard[] =>
  review.filter(item => !item.dictation && hasSolution(item) && !lacksItems(item))
    .map(item => ({ id: `${id}:${item.id}`, test: { id, title, submitted_at }, mistake: isMistake(item), item }));

/**
 * Loads the reviews of the latest submitted tests. Opening a test that is no longer submitted would start it, and a
 * teacher may allow a retake at any moment: so the list is read again right before every few tests, and only what it
 * still holds is opened. "after_fullscreen" keeps a full-screen strict test from starting even then.
 */
export async function loadRevision(list: () => Promise<MyAttempt[]>, open: (path: string) => Promise<{ submitted?: boolean; review?: ReviewItem[] }>) {
  let current: MyAttempt[] | null = await list();
  const wanted = current.filter(attempt => attempt.review).slice(0, REVISION_TESTS);
  const cards: RevisionCard[] = [];
  let failed = 0;
  for (let i = 0; i < wanted.length; i += AT_ONCE) {
    if (i) current = await list().catch(() => null);
    if (!current) { failed += wanted.length - i; break; }
    const ids = new Set(wanted.slice(i, i + AT_ONCE).map(attempt => attempt.id));
    const batch = current.filter(attempt => ids.has(attempt.id) && attempt.review);
    const replies = await Promise.allSettled(batch.map(attempt => open(`${attempt.href!.replace(/^\/s\//, "/api/share/")}?start=after_fullscreen`)));
    replies.forEach((reply, n) => {
      if (reply.status === "rejected") failed += 1;
      else if (reply.value.submitted === true && Array.isArray(reply.value.review)) cards.push(...reviewCards(batch[n], reply.value.review));
    });
  }
  return { cards: [...cards.filter(card => card.mistake), ...cards.filter(card => !card.mistake)], failed };
}

export const startRound = (cards: RevisionCard[], known: ReadonlySet<string>): RevisionRound =>
  ({ queue: cards.map(card => card.id).filter(id => !known.has(id)), hard: [], total: cards.length });

/** "Know it" takes the first card out; "once more" brings it back a few cards later. */
export function gradeCard({ queue: [id, ...rest], hard, total }: RevisionRound, knows: boolean): RevisionRound {
  if (knows || !id) return { queue: rest, hard, total };
  return { queue: [...rest.slice(0, COMES_BACK_AFTER), id, ...rest.slice(COMES_BACK_AFTER)], hard: hard.includes(id) ? hard : [...hard, id], total };
}

export const hardRound = ({ hard }: RevisionRound): RevisionRound => ({ queue: hard, hard: [], total: hard.length });

const keyFor = (userId: string) => `mugalim_cards:${userId}`;

export function readKnown(userId: string): Set<string> {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(keyFor(userId)) || "[]");
    return new Set(Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : []);
  } catch { return new Set(); }
}

export function saveKnown(userId: string, known: ReadonlySet<string>) {
  try {
    if (known.size) window.localStorage.setItem(keyFor(userId), JSON.stringify([...known].slice(-MAX_KNOWN)));
    else window.localStorage.removeItem(keyFor(userId));
  } catch { /* storage full or blocked: the cards still work until the page is closed */ }
}
