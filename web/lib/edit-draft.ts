import type { TestRow } from "./types";

// Unsaved edits of a test, kept in this browser so that Back, a closed tab or a phone call does not lose them.
// They hold the answer keys: one teacher's copies are never kept for the next one (see app/edit-draft-guard.tsx).
const PREFIX = "mugalim_edit_draft:";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
// The browser gives the whole site about five million characters.
const MAX_LENGTH = 500_000;
const MAX_DRAFTS = 5;

type Content = Pick<TestRow, "title" | "variants">;
/** `base` tells which saved version was edited, `sent` which one was on its way to the server meanwhile. */
export type EditDraft = Content & { at: number; base: string; sent?: string };

const keyFor = (owner: string, testId: string) => `${PREFIX}${owner}:${testId}`;
const allKeys = () => Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "");
const keys = () => allKeys().filter(key => key.startsWith(PREFIX));
const isFresh = (at: unknown, now: number) => typeof at === "number" && Math.abs(now - at) <= MAX_AGE_MS;

/** The same for the same content: the database trims the title and keeps the fields in an order of its own. */
export function contentMark({ title, variants }: Content): string {
  const text = JSON.stringify([(title ?? "").trim().slice(0, 180), variants], (_, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);
  let a = 5381, b = 52711;
  for (let i = 0; i < text.length; i += 1) { const code = text.charCodeAt(i); a = Math.imul(a, 33) ^ code; b = Math.imul(b, 31) + code | 0; }
  return `${text.length}.${a >>> 0}.${b >>> 0}`;
}

/** Whether the saved test is neither what was edited nor what this teacher was saving. */
export const isOutdatedDraft = (draft: EditDraft, saved: Content) => ![draft.base, draft.sent].includes(contentMark(saved));

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const listOf = (value: unknown, check: (item: unknown) => boolean) => value == null || (Array.isArray(value) && value.every(check));
const isText = (value: unknown) => typeof value === "string";
const has = (...fields: string[]) => (value: unknown) => isObject(value) && fields.every(field => isText(value[field]));

/** Only what the editor can show: the edits themselves may be unfinished, so this is looser than the check before saving. */
function isContent(value: Record<string, unknown>) {
  return isText(value.title) && isObject(value.variants) && Object.keys(value.variants).length > 0 && Object.values(value.variants).every(variant =>
    isObject(variant) && isText(variant.title) && listOf(variant.sources, has("label")) &&
    (variant.assessment == null || (isObject(variant.assessment) && Array.isArray(variant.assessment.rows) && listOf(variant.assessment.rows, has("criterion", "descriptor")))) &&
    Array.isArray(variant.questions) && variant.questions.every(question => has("id", "type", "question")(question) && (question.correct_answer == null || isText(question.correct_answer)) &&
      listOf(question.options, isText) && listOf(question.items, isText) && listOf(question.correct_answers, isText) && listOf(question.pairs, has("left", "right")) &&
      listOf(question.criteria, has("name")) && listOf(question.variables, has("name")) && (question.grade_norms == null || isObject(question.grade_norms))));
}

export function saveEditDraft(owner: string, testId: string, { at, base, sent, title, variants }: EditDraft) {
  try {
    const text = JSON.stringify({ at, base, sent, title, variants });
    if (text.length > MAX_LENGTH) throw new Error("Too long");
    window.localStorage.setItem(keyFor(owner, testId), text);
    pruneEditDrafts(owner, at);
  } catch { clearEditDraft(owner, testId); /* no room or blocked: older edits must not pass for the latest; leaving the page still asks first */ }
}

export function readEditDraft(owner: string, testId: string, now = Date.now()): EditDraft | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(keyFor(owner, testId)) || "null");
    return isObject(value) && isFresh(value.at, now) && isText(value.base) && (value.sent === undefined || isText(value.sent)) && isContent(value) ? value as EditDraft : null;
  } catch { return null; }
}

export function clearEditDraft(owner: string, testId: string) {
  try { window.localStorage.removeItem(keyFor(owner, testId)); } catch { /* blocked */ }
}

export function hasEditDrafts() {
  try { return keys().length > 0; } catch { return false; }
}

/** Supabase keeps the session under this key, also without a connection: no key means signed out. */
export function hasStoredSession() {
  try { return allKeys().some(key => /^sb-.+-auth-token$/.test(key)); } catch { return false; }
}

/** Leaves only the newest fresh drafts of this teacher; without a teacher, none. */
export function pruneEditDrafts(owner: string, now = Date.now()) {
  try {
    const mine = keys().map(key => {
      let at: unknown;
      try { at = JSON.parse(window.localStorage.getItem(key) || "null")?.at; } catch { /* unreadable */ }
      return { key, at: owner && key.startsWith(keyFor(owner, "")) && isFresh(at, now) ? at as number : 0 };
    }).sort((a, b) => b.at - a.at);
    mine.filter(({ at }, index) => !at || index >= MAX_DRAFTS).forEach(({ key }) => window.localStorage.removeItem(key));
  } catch { /* blocked */ }
}
