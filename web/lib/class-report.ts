import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import { schoolGrade, type SchoolGrade } from "./dictation";
import type { Dictionary } from "./i18n/dictionaries";
import { distinctTopic, variantLabel } from "./labels";
import type { TestRow } from "./types";

// The figures a teacher writes in a report. Every row is a submitted work, one per student
// (drafts are stored elsewhere); without a percentage it still waits for the teacher.
export type ReportAttempt = AnalyticsAttempt & { submitted_at: string };
export type WorstQuestion = { variant?: string; number: number; text: string; percent: number; graded: number };
export type ClassReport = NonNullable<ReturnType<typeof classReport>>;

// The whole percents of each grade, read from schoolGrade() itself.
const BANDS = ([5, 4, 3, 2] as const).map((grade) => {
  const percents = Array.from({ length: 101 }, (_, percent) => percent).filter((percent) => schoolGrade(percent) === grade);
  return { grade, from: percents[0], to: percents[percents.length - 1] };
});

/** The questions with the lowest results, with the same numbers as in the class analytics. */
function worstQuestions(test: TestRow, attempts: ReportAttempt[]): WorstQuestion[] {
  const names = Object.keys(test.variants);
  return names.flatMap((variant) => {
    const { questions, rows } = analyzeVariant(variant, attempts, test.variants[variant].questions);
    // A work of one question (a dictation, an essay) has nothing to compare.
    if (questions.length < 2) return [];
    return questions.flatMap(({ number, text, type, average, graded }, index) => {
      const taken = rows.filter((row) => row.cells[index] !== "absent").length;
      const percent = Math.round((average ?? 1) * 100);
      // Without a type the question is no longer in the test. Without a score in most works
      // (the teacher marked only the total) the few that have one do not speak for the class.
      return type && percent < 100 && graded * 2 >= taken ? [{ variant: names.length > 1 ? variant : undefined, number, text, percent, graded }] : [];
    });
  }).sort((a, b) => a.percent - b.percent || b.graded - a.graded).slice(0, 3);
}

/** The summary of all submitted works; null until at least one has its final result. */
export function classReport(test: TestRow, attempts: ReportAttempt[]) {
  const works = attempts.flatMap(({ percentage, submitted_at }) =>
    typeof percentage === "number" && Number.isFinite(percentage) ? [{ percentage, grade: schoolGrade(percentage), submitted_at }] : []);
  if (!works.length) return null;
  const share = (lowest: SchoolGrade) => {
    const count = works.filter((work) => work.grade >= lowest).length;
    const percent = Math.round(count / works.length * 100);
    // 100% only when it is everyone, 0% only when it is no one.
    return { count, percent: count === works.length ? 100 : count ? Math.min(Math.max(percent, 1), 99) : 0 };
  };
  // Two decimals like the average above the results; whole hundredths keep the halves exact.
  const hundredths = works.reduce((sum, work) => sum + Math.round(work.percentage * 100), 0);
  const dates = works.map((work) => work.submitted_at).sort((a, b) => Date.parse(a) - Date.parse(b));
  return {
    counted: works.length,
    pending: attempts.length - works.length,
    bands: BANDS.map((band) => ({ ...band, count: works.filter((work) => work.grade === band.grade).length })),
    average: Math.round(hundredths / works.length) / 100,
    quality: share(4),
    passed: share(3),
    worst: worstQuestions(test, attempts),
    dates: [dates[0], dates[dates.length - 1]],
  };
}

export const questionTitle = ({ number, variant }: WorstQuestion, t: Dictionary) =>
  `${t.testPage.question(number)}${variant ? ` (${variantLabel(variant, t)})` : ""}`;

/** Plain text for Word or a message, without student names. */
export function reportText(report: ClassReport, test: TestRow, t: Dictionary, date: (value: string) => string): string {
  const r = t.classReport;
  const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
  const title = oneLine(test.title);
  const about = [distinctTopic(test.topic, title), String(test.grade_level || "").trim()].filter(Boolean).join(" · ");
  const days = [...new Set(report.dates.map((day) => date(day)))].join(" – ");
  // Formulas and the {name} places of a problem would reach Word as code: such a question is named only by its number.
  const wording = (text: string) => /[$\\]|\{[A-Za-z]\w*\}/.test(text) ? "" : `: ${text.length > 90 ? `${text.slice(0, 90)}…` : text}`;
  return [
    [r.title, title && t.shareMessage.test(title), about, `${t.testPage.colSubmitted}: ${days}`],
    [r.counted(report.counted), report.pending > 0 && r.pending(report.pending)],
    report.bands.map((band) => `${r.grade(band.grade)} (${band.from}–${band.to}%): ${r.students(band.count)}`),
    [
      `${t.testPage.average}: ${report.average}%`,
      `${r.quality}: ${report.quality.percent}% (${r.shareNote("4–5", report.quality.count, report.counted)})`,
      `${r.passed}: ${report.passed.percent}% (${r.shareNote("3–5", report.passed.count, report.counted)})`,
    ],
    report.worst.length > 0 && [`${r.worst}:`, ...report.worst.map((question) =>
      `${questionTitle(question, t)}. ${t.testPage.itemSolved(question.percent, question.graded)}${wording(oneLine(question.text))}`),
      report.pending > 0 && r.worstNote],
  ].filter((block) => block !== false).map((block) => block.filter(Boolean).join("\n")).join("\n\n");
}
