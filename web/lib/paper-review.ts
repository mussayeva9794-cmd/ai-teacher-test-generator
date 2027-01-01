import { boardQuestions, questionVersions, type BoardItem } from "./board-review";
import { taskKey, type QuestionRef } from "./mistakes-test";
import { withProblemNumbers } from "./problem";
import { normalized } from "./scoring";
import { percentOf } from "./topic-groups";
import type { Question, TestVariant } from "./types";

// Error analysis of a work written on paper: the teacher types how many students got each question wrong. Numbers only, kept in this browser.

/** wrong: by the key of a question, see paperRows(). */
export type PaperTally = { students: number; wrong: Record<string, number> };
// question: with the numbers that were printed. task: the same in two variants that share the question.
export type PaperRow = { variant: string; key: string; number: number; question: Question; task: string; students: number; wrong: number };

export const MAX_STUDENTS = 500;
export const noTally: PaperTally = { students: 0, wrong: {} };

/** What was typed, as a whole number within the limits. */
export const wholeNumber = (text: string, max: number) => Math.min(Number(text.replace(/\D/g, "")), max);

/** The questions of a variant under their printed numbers, without written works. An edited question gets a new key, so an old count never lands on it. */
export function paperRows(name: string, variant: TestVariant, { students, wrong }: PaperTally): PaperRow[] {
  const versions = questionVersions(variant.questions);
  const printed = withProblemNumbers(variant, `print:${name}`).questions; // the seed of the print page
  return boardQuestions(variant.questions).items.map(({ number }) => {
    const original = variant.questions[number - 1], key = `${original.id}:${versions[original.id]}`;
    // Typing 25 passes through 2: the counts are limited here and stay whole in the tally.
    return { variant: name, key, number, question: printed[number - 1], task: taskKey(original), students, wrong: Math.min(wrong[key] ?? 0, students) };
  });
}

/** Whether some count belongs to a question that has been edited or removed since. */
export const isOutdated = (rows: PaperRow[], { wrong }: PaperTally) => Object.keys(wrong).some((key) => wrong[key] > 0 && !rows.some((row) => row.key === key));

type Counts = { students: number; wrong: number };
export const solvedPercent = ({ students, wrong }: Counts) => percentOf({ earned: students - wrong, possible: students });
const byShare = (a: Counts, b: Counts) => b.wrong / b.students - a.wrong / a.students;

/** Questions someone got wrong, hardest first. */
export const hardestRows = (rows: PaperRow[]) => rows.filter((row) => row.wrong > 0).sort(byShare);

export const paperBoard = (rows: PaperRow[]): BoardItem[] => hardestRows(rows).map((row) => (
  { number: row.number, question: row.question, graded: row.students, percent: solvedPercent(row), changed: false, example: false }));

/** Adds up the counts of the rows that share a name; rows without one, or not taken by anyone, are left out. */
function pooled(rows: PaperRow[], nameOf: (row: PaperRow) => string) {
  const sums = new Map<string, Counts & { first: PaperRow }>();
  for (const row of rows) {
    const name = nameOf(row), sum = sums.get(name);
    if (name && row.students) sums.set(name, { first: sum?.first ?? row, students: (sum?.students ?? 0) + row.students, wrong: (sum?.wrong ?? 0) + row.wrong });
  }
  return [...sums.values()].sort(byShare);
}

/** For the new test: the questions with mistakes of all variants, each task once, hardest first. */
export const paperMistakes = (rows: PaperRow[]): QuestionRef[] => pooled(rows, (row) => row.task).filter(({ wrong }) => wrong > 0).map(({ first }) => ({ variant: first.variant, id: first.question.id }));

const topicOf = ({ question }: PaperRow) => (question.skill_tag ?? "").replace(/\s+/g, " ").trim();

/** Weakest topic first; empty when topics say nothing more than the overall result. */
export function paperTopics(rows: PaperRow[]): { topics: { name: string; percent: number }[]; unlabelled: boolean } {
  const topics = pooled(rows, (row) => normalized(topicOf(row))).map((sum) => ({ name: topicOf(sum.first), percent: solvedPercent(sum) }));
  const unlabelled = rows.some((row) => row.students > 0 && !topicOf(row));
  return topics.length + Number(unlabelled) < 2 ? { topics: [], unlabelled: false } : { topics, unlabelled };
}

const storageKey = (testId: string, variant: string) => `mugalim_paper:${testId}:${variant}`;

export function readTally(testId: string, variant: string): PaperTally {
  try {
    const { students, wrong } = JSON.parse(window.localStorage.getItem(storageKey(testId, variant)) || "null");
    const fits = (value: unknown) => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= MAX_STUDENTS;
    return fits(students) && Object.values(wrong).every(fits) ? { students, wrong } : noTally;
  } catch { return noTally; /* nothing stored, unreadable or blocked */ }
}

/** False when the browser does not keep the numbers. */
export function writeTally(testId: string, variant: string, tally: PaperTally): boolean {
  try {
    if (tally === noTally) window.localStorage.removeItem(storageKey(testId, variant));
    else window.localStorage.setItem(storageKey(testId, variant), JSON.stringify(tally));
    return true;
  } catch { return false; }
}
