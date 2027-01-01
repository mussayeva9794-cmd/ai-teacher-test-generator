import type { Question } from "./types";
import { normalized, shownScore } from "./scoring";

// Class analytics computed in the browser from the attempts the teacher can
// already see: a student × question heat map and per-question statistics.

export type AnalyticsAttempt = {
  id: string;
  student_id?: string;
  student_name: string;
  student_email?: string | null;
  variant_name: string;
  answers: Record<string, unknown>;
  // The stored overall score (0-100); a teacher's manual review sets it by hand.
  percentage?: number | null;
  result?: { per_question?: { id: string; score: number | null; auto_score?: number; requires_manual_review?: boolean; points?: number; skill_tag?: string; dictation?: unknown }[]; manually_reviewed_by?: string; per_question_scoring?: string } | null;
  // The questions as this link gave them, see questionVersions().
  versions?: Record<string, string>;
};

export type QuestionStats = {
  id: string;
  number: number;
  text: string;
  type: Question["type"] | null;
  // Average score over graded answers, 0–1; null when nothing is graded yet.
  average: number | null;
  graded: number;
  unanswered: number;
  // The most frequent wrong answers, for questions with fixed options.
  wrongAnswers: { answer: string; count: number }[];
  level: "easy" | "ok" | "hard" | null;
};

// "absent": the student's version of the variant did not have this question.
export type HeatCell = number | null | "absent";
export type HeatRow = { attemptId: string; student: string; email: string | null; total: number | null; cells: HeatCell[] };

export type VariantAnalytics = { variant: string; attempts: number; questions: QuestionStats[]; rows: HeatRow[] };

const EASY = 0.9;
const HARD = 0.4;

export function isEmpty(value: unknown) {
  return value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0) ||
    (typeof value === "object" && !Array.isArray(value) && Object.values(value as object).every((item) => !item));
}

/** The same ticks are the same answer, whatever order this student saw the options in: they are listed as in the question. */
function key(value: unknown, options: string[]) {
  if (!Array.isArray(value)) return String(value ?? "").trim();
  const order = options.map(normalized), place = (item: string) => (order.indexOf(normalized(item)) + 1) || Infinity;
  return value.map(String).sort((a, b) => place(a) === place(b) ? (a < b ? -1 : a > b ? 1 : 0) : place(a) - place(b)).join("; ");
}

export function analyzeVariant(variant: string, attempts: AnalyticsAttempt[], questions: Question[]): VariantAnalytics {
  const mine = attempts.filter((attempt) => attempt.variant_name === variant);
  // Question ids come from the graded attempts (the link's snapshot);
  // the current test only supplies wording, which may have been edited since.
  const ids: string[] = [];
  for (const attempt of mine) for (const row of attempt.result?.per_question || []) if (!ids.includes(row.id)) ids.push(row.id);
  if (!ids.length) for (const question of questions) ids.push(question.id);
  const byId = new Map(questions.map((question) => [question.id, question]));
  // Students get their own question order; columns and numbers follow the test, removed questions come last.
  const removed = ids.filter((id) => !byId.has(id)).sort();
  const numbers = new Map([...byId.keys(), ...removed].map((id, index) => [id, index + 1]));
  ids.sort((a, b) => numbers.get(a)! - numbers.get(b)!);

  const rows: HeatRow[] = mine.map((attempt) => {
    const stored = new Map((attempt.result?.per_question || []).map((row) => [row.id, row]));
    // shownScore also rescores answers whose per-question scores a teacher's
    // manual review cleared.
    const cells = ids.map((id) => {
      const row = stored.get(id);
      // A question this attempt was not graded on (another link's version) is absent.
      if (!row) return "absent" as const;
      const question = byId.get(id);
      if (question) return shownScore(question, attempt.answers?.[id], row);
      return row && !row.requires_manual_review && typeof row.score === "number" ? row.score : null;
    });
    // The total covers the questions this student actually had.
    const own = cells.filter((cell) => cell !== "absent");
    const graded = own.filter((cell): cell is number => typeof cell === "number");
    return {
      attemptId: attempt.id, student: attempt.student_name, email: attempt.student_email ?? null, cells,
      total: typeof attempt.percentage === "number" ? attempt.percentage / 100
        : graded.length === own.length && own.length ? graded.reduce((sum, cell) => sum + cell, 0) / own.length : null,
    };
  });

  const stats = ids.map((id, index): QuestionStats => {
    const question = byId.get(id);
    const scores = rows.map((row) => row.cells[index]).filter((cell): cell is number => typeof cell === "number");
    const average = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null;
    const wrong = new Map<string, number>();
    let unanswered = 0;
    mine.forEach((attempt, row) => {
      if (rows[row].cells[index] === "absent") return;
      const answer = attempt.answers?.[id];
      if (isEmpty(answer)) { unanswered += 1; return; }
      const cell = rows[row].cells[index];
      if (question?.options && typeof cell === "number" && cell < 1) {
        const given = key(answer, question.options);
        wrong.set(given, (wrong.get(given) || 0) + 1);
      }
    });
    return {
      id, number: numbers.get(id)!, text: question?.question || "", type: question?.type || null,
      average, graded: scores.length, unanswered,
      wrongAnswers: [...wrong].map(([answer, count]) => ({ answer, count })).sort((a, b) => b.count - a.count).slice(0, 3),
      level: average === null || scores.length < 3 ? null : average >= EASY ? "easy" : average < HARD ? "hard" : "ok",
    };
  });
  return { variant, attempts: mine.length, questions: stats, rows };
}
