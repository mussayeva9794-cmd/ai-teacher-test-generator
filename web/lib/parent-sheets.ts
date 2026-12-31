// Class progress as sheets for a parents' meeting: one per student, with nothing on it about any other student.

import type { ProgressData, ProgressRow } from "./progress";
import { shownScore } from "./progress-export";

/** Fewer results would show a parent somebody else's score, or repeat their own child's as "the class". */
export const MIN_CLASS_RESULTS = 3;

export type SheetTest = { id: string; title: string; date: string; score: ProgressRow["cells"][number]; classAverage: number | null };

export type ParentSheet = {
  // Place in the pile, printed only when the name alone does not say whose sheet it is.
  number: number;
  name: string | null;
  numbered: boolean;
  tests: SheetTest[];
  average: number | null;
  // First and last graded scores, when there are at least two.
  change: { from: number; to: number } | null;
};

const isScore = (cell: ProgressRow["cells"][number]): cell is number => typeof cell === "number";

/** Emails are never printed, so an email typed in place of a name is not a name either. */
const paperName = (row: ProgressRow) => row.name && !row.name.includes("@") ? row.name : null;

function classAverage(rows: ProgressRow[], test: number): number | null {
  const scores = rows.map((row) => row.cells[test]).filter(isScore);
  if (scores.length < MIN_CLASS_RESULTS) return null;
  return Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
}

export function parentSheets({ columns, rows }: ProgressData): ParentSheet[] {
  const averages = columns.map((_, test) => classAverage(rows, test));
  return rows.map((row, index) => {
    const name = paperName(row);
    const scores = row.cells.filter(isScore).map(shownScore);
    return {
      number: index + 1,
      name,
      numbered: !name || rows.some((other) => other !== row && paperName(other) === name),
      tests: columns.map(({ id, title, date }, test) => {
        const cell = row.cells[test];
        return { id, title, date, score: isScore(cell) ? shownScore(cell) : cell, classAverage: averages[test] };
      }),
      average: row.average,
      change: scores.length >= 2 ? { from: scores[0], to: scores[scores.length - 1] } : null,
    };
  });
}

/** For the teacher's screen only: whose the numbered sheets are. */
export const numberedSheets = (data: ProgressData) =>
  parentSheets(data).flatMap((sheet, index) => sheet.numbered ? [{ number: sheet.number, email: data.rows[index].email }] : []);
