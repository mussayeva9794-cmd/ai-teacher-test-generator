// The item-by-item analysis a teacher hands in after a test: points of every student for every question, for Excel and for paper.
import { analyzeVariant, type HeatCell } from "./analytics";
import type { ReportAttempt } from "./class-report";
import { csvCell } from "./csv-export";
import type { Dictionary } from "./i18n/dictionaries";
import { variantLabel } from "./labels";
import { byAlphabet } from "./mark-list";
import { pointsOf } from "./result-slips";
import { normalized } from "./scoring";
import type { ClassRow, TestRow } from "./types";

type Work = ReportAttempt & { link_id: string };
type Link = { id: string; class_id: string | null };
// Cells hold points. As on the heat map, null is an answer without a score of its own and "absent" a question the student did not have.
// earned: null when the points do not give the stored percentage, as after a total typed by the teacher.
export type ItemRow = { key: string; name: string; cells: HeatCell[]; earned: number | null; max: number | null; percentage: number | null };
// max: a range when the points changed between links. earned, possible and percent leave out the answers without a score.
export type ItemColumn = { id: string; number: number; text: string; topic: string; max: string; taken: number; graded: number; earned: HeatCell; possible: HeatCell; percent: HeatCell };
export type ItemTable = { key: string; className: string | null; variant: string | null; dates: string[]; columns: ItemColumn[]; rows: ItemRow[]; average: number | null };

const isScore = (cell: HeatCell) => typeof cell === "number";
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number) => Math.round(value * 100) / 100;

/** A table for each class (that of the link) and each variant, with the scores and question numbers of the heat map. */
export function itemTables(variants: TestRow["variants"], attempts: Work[], links: Link[], classes: Pick<ClassRow, "id" | "name">[], t: Dictionary): ItemTable[] {
  const classOf = new Map(links.map((link) => [link.id, link.class_id]));
  const works = new Map(attempts.map((work) => [work.id, work]));
  const groups = [...new Set(attempts.map((work) => classOf.get(work.link_id) ?? null))]
    .map((id) => ({ id, name: id ? classes.find((row) => row.id === id)?.name || t.testPage.linkClassFallback : null }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || (a.name ?? "").localeCompare(b.name ?? "", "kk", { numeric: true }));
  const names = Object.keys(variants);
  const analytics = names.map((name) => ({ name, questions: variants[name].questions, data: analyzeVariant(name, attempts, variants[name].questions) }));

  return groups.flatMap((group) => analytics.flatMap(({ name, questions, data }): ItemTable[] => {
    const own = data.rows.flatMap((row) => {
      const work = works.get(row.attemptId)!;
      if ((classOf.get(work.link_id) ?? null) !== group.id) return [];
      const stored = new Map((work.result?.per_question ?? []).map((item) => [item.id, item.points ?? 1]));
      return [{ ...row, work, points: data.questions.map(({ id }) => stored.get(id) ?? 1) }];
    });
    // A question removed before this class took the test has no column here.
    const shown = data.questions.flatMap((question, i) => own.some((row) => row.cells[i] !== "absent") ? [{ ...question, i }] : []);
    if (!shown.length) return [];

    const columns = shown.map(({ id, number, text, i }): ItemColumn => {
      const taken = own.filter((row) => row.cells[i] !== "absent"), graded = taken.filter((row) => isScore(row.cells[i]));
      const earned = sum(graded.map((row) => (row.cells[i] as number) * row.points[i])), possible = sum(graded.map((row) => row.points[i]));
      const max = taken.map((row) => row.points[i]), range = [...new Set([Math.min(...max), Math.max(...max)])];
      return {
        id, number, text, topic: questions.find((question) => question.id === id)?.skill_tag?.trim() ?? "", max: range.join("–"), taken: taken.length, graded: graded.length,
        earned: graded.length ? round(earned) : null, possible: graded.length ? round(possible) : null,
        // A task worth no points in the table of a СОР/СОЧ has no percentage.
        percent: !graded.length ? null : possible ? Math.round(earned / possible * 100) : "absent",
      };
    });
    const rows = own.map(({ attemptId, student, email, total, cells, points }): ItemRow => {
      const scores = cells.flatMap((score, i) => score === "absent" ? [] : [{ score, points: points[i] }]);
      const reached = total === null ? null : pointsOf(scores, total * 100);
      const twin = own.some((other) => other.attemptId !== attemptId && normalized(other.student) === normalized(student));
      return {
        key: attemptId, name: !student.trim() ? email || t.testPage.topicsNoName : twin && email ? `${student} (${email})` : student,
        cells: shown.map(({ i }) => { const cell = cells[i]; return isScore(cell) ? round(cell * points[i]) : cell; }),
        earned: reached?.earned ?? null, max: reached?.max ?? null, percentage: total === null ? null : round(total * 100),
      };
    }).sort((a, b) => byAlphabet(a.name, b.name));
    const dates = own.map(({ work }) => work.submitted_at).sort((a, b) => Date.parse(a) - Date.parse(b));
    const final = rows.flatMap((row) => row.percentage ?? []);
    return [{
      key: `${group.id} ${name}`, className: group.name ?? (groups.length > 1 ? t.testPage.linkNoClass.replace(/^[\s·]+/, "") : null), variant: names.length > 1 ? name : null,
      dates: [dates[0], dates[dates.length - 1]], columns, rows, average: final.length ? round(sum(final) / final.length) : null,
    }];
  }));
}

/** What a cell says: never 0 for an answer that has no score. */
export const itemText = (value: HeatCell) => value === "absent" ? "" : value === null ? "…" : String(value);

/** The points and the percentage at the end of a student's row. With a percentage alone the points stay empty. */
export const itemTotals = ({ earned, max, percentage }: ItemRow) => [earned, max, percentage].map((value) => itemText(percentage === null ? null : value ?? "absent"));

/** The class under the students: each row's name and its cells. */
export const itemFooter = ({ columns }: ItemTable, t: Dictionary): [string, string[]][] => (["earned", "possible", "percent"] as const)
  .map((key) => [t.itemAnalysis[key], columns.map((column) => itemText(column[key]))]);

export function itemHeading({ className, variant, dates }: ItemTable, t: Dictionary, date: (value: string) => string): string {
  const days = [...new Set(dates.map((day) => date(day)))].join(" – ");
  return [className, variant && variantLabel(variant, t), `${t.testPage.colSubmitted}: ${days}`].filter(Boolean).join(" · ");
}

/** What the empty and unusual cells of the table mean. */
export const itemNotes = ({ rows }: ItemTable, t: Dictionary): string[] => [
  rows.some((row) => row.cells.includes(null)) && t.itemAnalysis.pendingNote,
  rows.some((row) => row.cells.includes("absent")) && t.itemAnalysis.absentNote,
  rows.some((row) => row.percentage !== null && row.earned === null) && t.itemAnalysis.totalNote,
].filter((note) => note !== false);

/** The questions with the lowest results, hardest first. As in the class report, a few scores among many answers without one do not speak for the class. */
export const hardestItems = ({ columns }: ItemTable) => columns.length < 2 ? [] : columns
  .filter(({ percent, graded, taken }) => isScore(percent) && percent < 100 && graded * 2 >= taken)
  .sort((a, b) => (a.percent as number) - (b.percent as number) || a.number - b.number).slice(0, 5);

/** All tables in one file, like the other files for Excel: semicolons, a byte order mark and a decimal comma. */
export function itemCsv(tables: ItemTable[], title: string, t: Dictionary, date: (value: string) => string): string {
  const number = (text: string) => text.replace(".", ",");
  return `\ufeff${[
    [`${t.itemAnalysis.title}: ${title}`],
    ...tables.flatMap((table) => [
      [], [itemHeading(table, t, date)],
      ["№", t.testPage.heatStudent, ...table.columns.map((column) => column.number), t.testPage.rubricPoints, t.markList.maxPoints, "%"],
      ["", t.markList.maxPoints, ...table.columns.map((column) => number(column.max)), "", "", ""],
      ...table.rows.map((row, i) => [i + 1, row.name, ...[...row.cells.map(itemText), ...itemTotals(row)].map(number)]),
      ...itemFooter(table, t).map(([name, cells], i) => ["", name, ...cells.map(number), "", "", i === 2 ? number(itemText(table.average)) : ""]),
      ...itemNotes(table, t).map((note) => [note]),
    ]),
  ].map((row) => row.map(csvCell).join(";")).join("\n")}`;
}
