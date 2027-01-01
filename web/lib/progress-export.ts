// The class progress table outside the site: a file for Excel and pages of paper.

import { csvCell } from "./csv-export";
import { safeFileText } from "./file-name";
import type { ProgressData, ProgressRow } from "./progress";

export type ProgressWords = { student: string; email: string; average: string; trend: string; pending: string; truncated: string };

/** The score as the table shows it: whole percents. */
export const shownScore = (cell: number) => Math.round(cell);

export function trendLabel(trend: number | null): string {
  return trend === null ? "—" : trend > 0 ? `+${trend}` : trend < 0 ? `−${-trend}` : "＝";
}

/** The table on screen as spreadsheet rows. Scores stay numbers; a test not taken is an empty cell, never 0. */
export function progressSheet({ columns, rows, truncated }: ProgressData, words: ProgressWords): (string | number)[][] {
  return [
    [words.student, words.email, ...columns.map((test, i) => `${i + 1}. ${test.title}`), `${words.average} (%)`, words.trend],
    ...rows.map((row) => [
      row.name ?? row.email, row.email,
      ...row.cells.map((cell) => cell === null ? "" : cell === "pending" ? words.pending : shownScore(cell)),
      row.average ?? "", row.trend ?? "",
    ]),
    ...(truncated ? [[], [words.truncated]] : []),
  ];
}

/**
 * Semicolons, because Excel with Russian or Kazakh settings puts a file with commas into one column.
 * The byte order mark tells it the letters are UTF-8.
 */
export const progressCsv = (data: ProgressData, words: ProgressWords) =>
  `\ufeff${progressSheet(data, words).map((row) => row.map(csvCell).join(";")).join("\n")}`;

export const progressFileName = (title: string, className: string, date: string) =>
  `${[title, className, date].map((part) => safeFileText(part)).filter(Boolean).join(" ")}.csv`;

/** Column numbers for each printed table, shared out evenly: at most 12 tests fit across A4. */
export function progressPages(tests: number, most = 12): number[][] {
  const pages = Math.ceil(tests / most);
  const size = Math.ceil(tests / pages);
  return Array.from({ length: pages }, (_, page) => Array.from({ length: Math.min(size, tests - page * size) }, (_, i) => page * size + i));
}

/** The name on paper; the email is added only when the class has two students of that name. */
export function printedName(row: ProgressRow, rows: ProgressRow[]): string {
  if (!row.name) return row.email;
  return rows.some((other) => other !== row && other.name === row.name) ? `${row.name} (${row.email})` : row.name;
}
