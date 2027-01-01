// The item-by-item analysis a teacher hands in after a test: points of every student for every question, for Excel and for paper.
import { analyzeVariant, type AnalyticsAttempt, type HeatCell } from "./analytics";
import { csvCell } from "./csv-export";
import type { Dictionary } from "./i18n/dictionaries";
import { variantLabel } from "./labels";
import { byAlphabet, inGroup, markGroups, type MarkLink, type MarkWork } from "./mark-list";
import { pointsOf } from "./result-slips";
import { normalized } from "./scoring";
import type { ClassRow, TestRow } from "./types";

type Work = AnalyticsAttempt & MarkWork;
// Cells hold points. As on the heat map, null is an answer without a score of its own and "absent" a question the student did not have.
// earned: null when the points do not give the stored percentage, as after a total typed by the teacher.
export type ItemRow = { key: string; name: string; cells: HeatCell[]; earned: number | null; max: number | null; percentage: number | null };
// max: a range when the points changed between links. earned, possible and percent are null until every answer has a score: the few that have one do not speak for the class.
export type ItemColumn = { id: string; number: number; text: string; topic: string; max: string; earned: HeatCell; possible: HeatCell; percent: HeatCell };
export type ItemTable = { key: string; className: string | null; variant: string | null; dates: string[]; columns: ItemColumn[]; rows: ItemRow[]; average: number | null };

const isScore = (cell: HeatCell) => typeof cell === "number";
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const round = (value: number) => Math.round(value * 100) / 100;

/** A table for each class and each variant, with the scores and question numbers of the heat map. The classes are those of the mark list: a student of two classes is in both, and one of none in the last table. */
export function itemTables(variants: TestRow["variants"], attempts: Work[], links: MarkLink[], classes: ClassRow[], t: Dictionary): ItemTable[] {
  const works = new Map(attempts.map((work) => [work.id, work]));
  const ofClasses = markGroups(links, classes, attempts).filter((group) => !group.link)
    .map((group) => ({ id: group.id, name: group.className || t.testPage.linkClassFallback, works: attempts.filter(inGroup(group)) })).filter((group) => group.works.length);
  const others = attempts.filter((work) => !ofClasses.some((group) => group.works.includes(work)));
  const groups = [...ofClasses, ...(others.length ? [{ id: "", name: null, works: others }] : [])];
  const names = Object.keys(variants);
  const analytics = names.map((name) => ({ name, questions: variants[name].questions, data: analyzeVariant(name, attempts, variants[name].questions) }));

  return groups.flatMap((group) => analytics.flatMap(({ name, questions, data }): ItemTable[] => {
    const own = data.rows.flatMap((row) => {
      const work = works.get(row.attemptId)!;
      if (!group.works.includes(work)) return [];
      const stored = new Map((work.result?.per_question ?? []).map((item) => [item.id, item.points ?? 1]));
      return [{ ...row, work, points: data.questions.map(({ id }) => stored.get(id) ?? 1) }];
    });
    // A question removed before this class took the test has no column here.
    const shown = data.questions.flatMap((question, i) => own.some((row) => row.cells[i] !== "absent") ? [{ ...question, i }] : []);
    if (!shown.length) return [];

    const columns = shown.map(({ id, number, text, i }): ItemColumn => {
      const taken = own.filter((row) => row.cells[i] !== "absent"), complete = taken.every((row) => isScore(row.cells[i]));
      const earned = sum(taken.map((row) => Number(row.cells[i]) * row.points[i])), max = taken.map((row) => row.points[i]), possible = sum(max);
      const range = [...new Set([Math.min(...max), Math.max(...max)])];
      return {
        id, number, text, topic: questions.find((question) => question.id === id)?.skill_tag?.trim() ?? "", max: range.join("–"),
        earned: complete ? round(earned) : null, possible: complete ? round(possible) : null,
        // A task worth no points in the table of a СОР/СОЧ has no percentage.
        percent: !complete ? null : possible ? Math.round(earned / possible * 100) : "absent",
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

/** The average of the final results, apart from the table: its percentages by question also count works still being checked. */
export const itemAverage = ({ average }: ItemTable, t: Dictionary) => average === null ? "" : `${t.itemAnalysis.average}: ${average}%`;

/** The questions with the lowest results, hardest first. */
export const hardestItems = ({ columns }: ItemTable) => columns.length < 2 ? [] : columns
  .filter(({ percent }) => isScore(percent) && percent < 100)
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
      ...itemFooter(table, t).map(([name, cells]) => ["", name, ...cells.map(number), "", "", ""]),
      ...[number(itemAverage(table, t))].filter(Boolean).map((line) => [line]),
      ...itemNotes(table, t).map((note) => [note]),
    ]),
  ].map((row) => row.map(csvCell).join(";")).join("\n")}`;
}
