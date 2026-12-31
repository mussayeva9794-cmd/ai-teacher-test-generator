import type { AnalyticsAttempt } from "./analytics";
import { journalRows, type JournalAttempt, type JournalRow } from "./journal";
import { normalized } from "./scoring";
import type { TestRow } from "./types";

// Paper slips with the result of each submitted work, for students and parents.
// Only stored scores are shown: nothing here grades an answer again.
type StoredRow = { id: string; score: number | null; skill_tag: string; auto_score?: number; requires_manual_review?: boolean; points?: number; dictation?: unknown };
export type SlipWork = AnalyticsAttempt & JournalAttempt<StoredRow> & {
  submitted_at: string;
  result?: { manually_reviewed_by?: string; per_question_scoring?: string; per_question: StoredRow[] } | null;
};
type Row = JournalRow<StoredRow>;
// math: the answer was picked from the teacher's texts, where dollar signs mark a formula.
export type SlipMistake = Pick<Row, "number" | "text" | "changed" | "given" | "correct"> & { key: string; score: number; math: boolean; dictation?: unknown };
export type Slip = ReturnType<typeof resultSlip>;

/** Questions described in full; the rest are named by number, so that a slip stays within a page. */
export const DETAILED = 10;

/** Cuts a long text, but never through a formula: half of one would be printed as code. */
export function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  const whole = cut.split("$").length % 2 ? cut : cut.slice(0, cut.lastIndexOf("$"));
  return whole.trim() ? `${whole.trimEnd()}…` : text;
}

/** Points as the grader added them up; null unless they give exactly the stored percentage. */
function pointsOf(rows: StoredRow[], percentage: number) {
  const sum = (share: (row: StoredRow) => number) => rows.reduce((total, row) => total + share(row) * (row.points ?? 1), 0);
  const earned = sum((row) => row.score ?? NaN), max = sum(() => 1);
  const round = (value: number) => Math.round(value * 100) / 100;
  return Math.abs(earned / max * 100 - percentage) < 0.01 ? { earned: round(earned), max: round(max) } : null;
}

function resultSlip(work: SlipWork, variants: TestRow["variants"]) {
  const questions = variants[work.variant_name]?.questions ?? [];
  const stored = work.result?.per_question ?? [];
  const percentage = work.percentage ?? null;
  // The teacher typed only the total: answers they judged have no marks of their own.
  const byHand = Boolean(work.result?.manually_reviewed_by) || work.result?.per_question_scoring === "unscored";
  const rows = journalRows(work, questions, work.versions ?? null).map((row) => {
    const { requires_manual_review, score, auto_score, dictation } = row.stored;
    return { ...row, score: requires_manual_review || (byHand && dictation) ? null : score ?? auto_score ?? null };
  });
  const unscored = rows.filter((row) => row.score === null);
  // Full marks from the teacher overrule the marks of the automatic check.
  const missed = byHand && percentage === 100 ? [] : rows.filter((row) => row.score !== null && row.score < 1);
  const mistakes = missed.slice(0, DETAILED).map((row): SlipMistake => {
    const question = questions.find(({ id }) => id === row.stored.id);
    const { number, changed, stored: { id: key, dictation } } = row;
    const answer = work.answers?.[key];
    // Matching or ordering left untouched is no answer, not a wrong one.
    const blank = answer !== null && typeof answer === "object" && !Object.values(answer).some(Boolean);
    return {
      key, number, changed, dictation, score: row.score!,
      math: Boolean(question?.options || question?.pairs || question?.items),
      text: row.text && shorten(row.text, 240),
      given: blank ? "" : shorten(row.given, 160),
      // The right answer of a dictation is its whole text.
      correct: dictation || question?.type === "dictation" ? "" : shorten(row.correct, 300),
    };
  });
  return {
    id: work.id, name: work.student_name, email: null as string | null, variant: work.variant_name, submitted: work.submitted_at,
    percentage,
    points: percentage === null || byHand ? null : pointsOf(stored, percentage),
    mistakes,
    more: missed.slice(DETAILED).map((row) => row.number),
    waiting: byHand ? [] : unscored.map((row) => row.number),
    inTotal: byHand && percentage !== 100 ? unscored.map((row) => row.number) : [],
    topics: missed.map((row) => row.stored.skill_tag?.trim())
      .filter((topic, index, topics) => topic && topics.findIndex((other) => normalized(other) === normalized(topic)) === index),
    allRight: percentage !== null && !missed.length && (percentage === 100 || (rows.length > 0 && !unscored.length)),
    unsure: missed.slice(0, DETAILED).some((row) => row.unsure),
  };
}

/** One slip for each submitted work, by name; students with the same name are told apart by email. */
export function resultSlips(works: SlipWork[], variants: TestRow["variants"]): Slip[] {
  const names = works.map((work) => normalized(work.student_name));
  return works.map((work, index) => {
    const twin = names.some((name, other) => other !== index && name === names[index]);
    return { ...resultSlip(work, variants), email: twin ? work.student_email ?? null : null };
  }).sort((a, b) => a.name.localeCompare(b.name, "kk") || Date.parse(a.submitted) - Date.parse(b.submitted));
}
