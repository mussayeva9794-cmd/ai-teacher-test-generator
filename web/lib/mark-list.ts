import { BANDS } from "./class-report";
import { csvCell } from "./csv-export";
import { schoolGrade, type SchoolGrade } from "./dictation";
import type { Dictionary } from "./i18n/dictionaries";
import { clean, emailOf, type SubmittedAttempt } from "./not-submitted";
import { pointsOf } from "./result-slips";
import { normalized } from "./scoring";
import type { ClassRow, ShareSettings, TestRow } from "./types";

// The marks a teacher copies into the electronic journal, in the order of its class list. Only stored results are shown.
export type MarkWork = SubmittedAttempt & {
  variant_name: string; percentage: number | null; submitted_at: string;
  result?: { per_question?: { id: string; skill_tag: string; score: number | null; points?: number }[] } | null;
};
export type MarkLink = { id: string; class_id: string | null; is_active: boolean; variant_name: string; created_at: string; settings: ShareSettings | null };
type Member = { student_id: string | null; email: string; name?: string | null };
/** A class with all its links, or one link given without a class. */
export type MarkGroup = { id: string; className: string | null; link: MarkLink | null; linkIds: string[]; members: Member[] };
type Points = { earned: number; max: number };
export type MarkRow = { key: string; name: string; state: "done" | "waiting" | "missing"; percentage: number | null; grade: SchoolGrade | null; points: Points | null };

// Many browsers have no Kazakh collation and put І next to И and Ү before Ұ. The highest character after a base letter
// places the letter right behind it, as in the alphabet: У Ұ Ү, Ы І.
const sortKey = (name: string) => name.toLowerCase().replace(/[ұүі]/g, (letter) => ({ ұ: "у\uffff", ү: "у\uffff\uffff", і: "ы\uffff" })[letter]!);
export const byAlphabet = (a: string, b: string) => sortKey(a).localeCompare(sortKey(b), "kk");

export function markGroups(links: MarkLink[], classes: ClassRow[], works: MarkWork[]): MarkGroup[] {
  const used = new Set(works.map((work) => work.link_id));
  // A closed link nobody used was most likely made by mistake, as in "who has not submitted".
  const shown = links.filter((link) => link.is_active || used.has(link.id));
  const known = new Map(classes.flatMap((row) => row.web_class_members).map((member): [string, Member] => [clean(member.email), member]));
  const ids = [...new Set(shown.flatMap((link) => link.class_id ?? []))];
  return [
    ...ids.map((id) => {
      const row = classes.find((item) => item.id === id);
      return { id, className: row?.name ?? "", link: null, linkIds: shown.filter((link) => link.class_id === id).map((link) => link.id), members: row?.is_active ? row.web_class_members : [] };
    }).sort((a, b) => a.className.localeCompare(b.className, undefined, { numeric: true })),
    ...shown.filter((link) => !link.class_id).map((link) => ({
      id: link.id, className: null, link, linkIds: [link.id],
      members: (link.settings?.allowed_students ?? []).map((email) => known.get(clean(email)) ?? { student_id: null, email }),
    })),
  ];
}

/** The points of a SOR/SOCH, as in its table. A percentage typed by the teacher gives points only when it is that of a whole number of them. */
function tablePoints(work: MarkWork, percentage: number): Points | null {
  const rows = work.result?.per_question ?? [];
  if (!rows.length || rows.some((row) => row.points === undefined)) return null;
  const max = rows.reduce((sum, row) => sum + row.points!, 0);
  const earned = Math.round(percentage * max / 100);
  return pointsOf(rows, percentage) ?? (max > 0 && Math.abs(earned / max * 100 - percentage) <= 0.5 ? { earned, max } : null);
}

/** One row per student: everyone who submitted by a link of the group or is on its list; without a group, by any link or list. */
export function markList(works: MarkWork[], groups: MarkGroup[], chosen: MarkGroup | undefined, variants: TestRow["variants"], noName: string): MarkRow[] {
  const latest = new Map<string, MarkWork>();
  for (const work of works) {
    const other = latest.get(work.student_id);
    if (!other || Date.parse(work.submitted_at) > Date.parse(other.submitted_at)) latest.set(work.student_id, work);
  }
  // By email too: a student who came by an open link is not tied to the class list yet.
  const accounts = new Set([...latest.values()].flatMap((work) => [work.student_id, emailOf(work)]));
  const members = new Map((chosen ? [chosen] : groups).flatMap((group) => group.members).map((member) => [clean(member.email), member]));
  const listed = new Set([...members].flatMap(([email, { student_id }]) => [email, student_id]));
  const rows = [
    // A student has one work per test, so a listed one who used another link has submitted it for this class as well.
    ...[...latest.values()].filter((work) => !chosen || chosen.linkIds.includes(work.link_id) || listed.has(work.student_id) || listed.has(emailOf(work))).map((work) => {
      const percentage = typeof work.percentage === "number" && Number.isFinite(work.percentage) ? work.percentage : null;
      const points = percentage === null ? null : tablePoints(work, percentage);
      const grade = percentage === null || points || variants[work.variant_name]?.assessment ? null : schoolGrade(percentage);
      return { key: work.student_id, name: work.student_name, email: work.student_email, state: percentage === null ? "waiting" as const : "done" as const, percentage, grade, points };
    }),
    ...[...members].filter(([email, { student_id }]) => !accounts.has(email) && !(student_id && accounts.has(student_id))).map(([email, member]) =>
      ({ key: email, name: member.name || email, email, state: "missing" as const, percentage: null, grade: null, points: null })),
  ].map((row) => ({ ...row, name: row.name?.replace(/\s+/g, " ").trim() || row.email || noName }));
  const names = new Map<string, number>();
  for (const { name } of rows) names.set(normalized(name), (names.get(normalized(name)) ?? 0) + 1);
  // Namesakes are told apart by email.
  return rows.map(({ email, ...row }) => ({ ...row, name: names.get(normalized(row.name))! > 1 && email && email !== row.name ? `${row.name} (${email})` : row.name }))
    .sort((a, b) => byAlphabet(a.name, b.name) || (a.key < b.key ? -1 : 1));
}

/** The same bands as in the class report. */
export const markScale = BANDS.map(({ grade, from, to }) => `${grade} (${from}–${to}%)`).join(", ");

export const markLabel = ({ state, percentage, grade, points }: MarkRow, t: Dictionary) =>
  state === "missing" ? t.markList.missing : percentage === null ? t.testPage.awaitingReview
    : points ? `${points.earned} / ${points.max} (${percentage}%)` : grade ? t.written.resultGrade(grade, percentage) : `${percentage}%`;

/** Plain text for a message. */
export const markText = (rows: MarkRow[], heading: string[], t: Dictionary) => [
  heading.filter(Boolean).join("\n"), rows.map((row, i) => `${i + 1}. ${row.name} — ${markLabel(row, t)}`).join("\n"),
].join("\n\n");

/** A file for Excel like that of the class progress. A decimal comma: with Russian or Kazakh settings Excel reads 12.5 as a date. */
export function markCsv(rows: MarkRow[], t: Dictionary): string {
  const points = rows.some((row) => row.points), grades = !points || rows.some((row) => row.grade);
  const number = (value: number | null | undefined) => value == null ? "" : String(value).replace(".", ",");
  const [, , , percent, grade] = t.testPage.csvHeaders;
  return `\ufeff${[
    ["№", t.classes.progressStudent, ...(grades ? [grade] : []), ...(points ? [t.testPage.rubricPoints, t.markList.maxPoints] : []), percent],
    ...rows.map((row, i) => {
      const cells = [...(grades ? [number(row.grade)] : []), ...(points ? [number(row.points?.earned), number(row.points?.max)] : []), number(row.percentage)];
      return [i + 1, row.name, ...(row.state === "done" ? cells : [markLabel(row, t), ...cells.slice(1)])];
    }),
  ].map((row) => row.map(csvCell).join(";")).join("\n")}`;
}
