import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import { schoolGrade, type SchoolGrade } from "./dictation";
import type { Dictionary } from "./i18n/dictionaries";
import { distinctTopic, variantLabel } from "./labels";
import type { TestRow } from "./types";

// The figures a teacher writes in a report after a test. Every row here is a
// submitted work, one per student (drafts are stored elsewhere); a work without
// a percentage waits for the teacher and is left out of the grades.

export type ReportAttempt = AnalyticsAttempt & { submitted_at: string };
export type WorstQuestion = { variant: string; number: number; text: string; percent: number; graded: number };
export type ClassReport = NonNullable<ReturnType<typeof classReport>>;

const TEXT_LENGTH = 90;

// The whole percents of each grade, read from schoolGrade() itself.
const BANDS = ([5, 4, 3, 2] as const).map((grade) => {
  const percents = Array.from({ length: 101 }, (_, percent) => percent).filter((percent) => schoolGrade(percent) === grade);
  return { grade, from: percents[0], to: percents[percents.length - 1] };
});

function shortText(text: string) {
  const letters = [...text.replace(/\s+/g, " ").trim()];
  return letters.length > TEXT_LENGTH ? `${letters.slice(0, TEXT_LENGTH).join("").trimEnd()}…` : letters.join("");
}

/** The questions with the lowest results, with the same numbers as in the class analytics. */
function worstQuestions(test: TestRow, attempts: ReportAttempt[]): WorstQuestion[] {
  return Object.keys(test.variants).flatMap((variant) => {
    const { questions, rows } = analyzeVariant(variant, attempts, test.variants[variant].questions);
    // A work of one question (a dictation, an essay) has nothing to compare.
    if (questions.length < 2) return [];
    return questions.flatMap(({ number, text, average, graded }, index) => {
      const taken = rows.filter((row) => row.cells[index] !== "absent").length;
      const percent = Math.round((average ?? 1) * 100);
      // Answers the teacher marks only in the total have no score of their own: a few blank ones do not speak for the class.
      return percent < 100 && graded * 2 >= taken ? [{ variant, number, text: shortText(text), percent, graded }] : [];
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
    // When the first and the last counted works were submitted.
    dates: [dates[0], dates[dates.length - 1]],
  };
}

export function questionTitle(question: WorstQuestion, test: TestRow, t: Dictionary): string {
  const title = t.testPage.question(question.number);
  return Object.keys(test.variants).length > 1 ? `${title} (${variantLabel(question.variant, t)})` : title;
}

/** Plain text for Word or a message, without student names. */
export function reportText(report: ClassReport, test: TestRow, t: Dictionary, date: (value: string) => string): string {
  const r = t.classReport;
  const title = test.title.replace(/\s+/g, " ").trim();
  const about = [distinctTopic(test.topic, title), String(test.grade_level || "").trim()].filter(Boolean).join(" · ");
  const days = [...new Set(report.dates.map((day) => date(day)))].join(" – ");
  return [
    [r.title, title && t.shareMessage.test(title), about, r.submitted(days)],
    [r.counted(report.counted), report.pending > 0 && r.pending(report.pending)],
    report.bands.map((band) => `${r.grade(band.grade)} (${band.from}–${band.to}%): ${r.students(band.count)}`),
    [
      `${t.testPage.average}: ${report.average}%`,
      `${r.quality}: ${report.quality.percent}% (${r.qualityNote(report.quality.count, report.counted)})`,
      `${r.passed}: ${report.passed.percent}% (${r.passedNote(report.passed.count, report.counted)})`,
    ],
    report.worst.length > 0 && [`${r.worst}:`, ...report.worst.map((question) =>
      `${questionTitle(question, test, t)}. ${t.testPage.itemSolved(question.percent, question.graded)}: ${question.text || t.testPage.itemNoText}`),
      report.pending > 0 && r.worstNote],
  ].filter((block) => block !== false).map((block) => block.filter(Boolean).join("\n")).join("\n\n");
}
