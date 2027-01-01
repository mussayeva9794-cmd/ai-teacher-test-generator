import type { AnalyticsAttempt, HeatCell, HeatRow, VariantAnalytics } from "./analytics";
import { instantiateProblem, seededRandom } from "./problem";
import { isWrittenType, questionProblem } from "./question-validation";
import { normalized, questionScore } from "./scoring";
import type { Question } from "./types";

// topic: shown above the question when the questions come from several topics.
export type BoardQuestion = { number: number; question: Question; topic?: string };
// percent: null when some answers have no score of their own or were given to another version of the question (changed).
// split: how the class answered, for questions with options to choose from.
export type BoardItem = BoardQuestion & { graded: number; percent: number | null; changed: boolean; example: boolean; split?: AnswerSplit };
// options: in the order of the question; of: how many students were given it.
export type AnswerSplit = { options: { count: number; percent: number }[]; unanswered: number; of: number };

/** Every question of a variant for the board, in the order of the test, and the numbers of those left out: written works and unfinished ones. */
export function boardQuestions(questions: Question[]): { items: BoardQuestion[]; skipped: number[] } {
  const all = questions.map((question, index) => ({ number: index + 1, question }));
  const fits = ({ question }: BoardQuestion) => !isWrittenType(question.type) && !questionProblem(question);
  return {
    items: all.filter(fits).map(({ number, question }) => ({ number, question: instantiateProblem(question, `board:${question.id}`) })),
    skipped: all.filter((item) => !fits(item)).map(({ number }) => number),
  };
}

// Everything students see or are graded by. JSON keeps this order at every level, whatever order the database returns.
const VERSION_FIELDS = ["type", "question", "options", "pairs", "left", "right", "items", "correct_answer", "correct_answers", "formula", "variables",
  "name", "min", "max", "step", "unit", "tolerance", "answer_kind", "dictation_mode", "grade_norms", "five", "four", "three", "spelling", "punctuation", "total"];

/** A short fingerprint of each question by its id: it differs once the question or its key is edited. */
export const questionVersions = (questions: Question[]): Record<string, string> => Object.fromEntries(questions.map((question) =>
  [question.id, Math.floor(seededRandom(JSON.stringify(question, VERSION_FIELDS))() * 2 ** 32).toString(36)]));

/** All but the questions everyone solved, hardest first, those without a percentage last; no essays, whose key is the teacher's private notes. */
export function boardItems({ questions: stats, rows }: VariantAnalytics, questions: Question[], attempts: AnalyticsAttempt[]): BoardItem[] {
  const works = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const ids = stats.map((stat) => stat.id);
  const versions = questionVersions(questions);
  return stats.flatMap(({ id, number, graded, average, unanswered }, column) => {
    const question = questions.find((item) => item.id === id);
    if (!question || question.type === "essay" || questionProblem(question)) return [];
    const taken = rows.filter((row) => row.cells[column] !== "absent");
    const unscored = taken.filter((row) => row.cells[column] === null);
    const fits = taken.every((row) => fitsKey(question, works.get(row.attemptId)!, row.cells[column]));
    if ((average ?? 1) >= 1 && fits && unscored.every((row) => accepted(row, works.get(row.attemptId)!, ids, id))) return [];
    const changed = !fits || taken.some((row) => (works.get(row.attemptId)!.versions?.[id] ?? versions[id]) !== versions[id]);
    return [{
      number, graded, changed, question: instantiateProblem(question, `board:${id}`), example: question.type === "problem" && Boolean(question.variables?.length),
      // 100% would say that nobody was wrong.
      percent: changed || unscored.length ? null : Math.min(Math.round(average! * 100), 99),
      split: changed ? undefined : answerSplit(question, taken.map((row) => works.get(row.attemptId)!.answers?.[id]), unanswered),
    }];
  }).sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100));
}

/** How many students chose each option; one who ticked several counts for each. Typed answers stay off the board: they may hold names or rude words. */
function answerSplit({ type, options = [] }: Question, answers: unknown[], unanswered: number): AnswerSplit | undefined {
  if (type !== "multiple_choice" && type !== "true_false" && type !== "multiple_select") return;
  const known = options.map(normalized);
  const chosen = answers.map((answer) => new Set((type === "multiple_select" ? [answer].flat() : [answer]).map(normalized).filter(Boolean)));
  // An answer that is no longer among the options: the question was not the same, even if its link does not tell.
  if (chosen.some((picks) => [...picks].some((pick) => !known.includes(pick)))) return;
  const of = answers.length;
  return { unanswered, of, options: known.map((option) => {
    const count = chosen.filter((picks) => picks.has(option)).length;
    // Rounding must not turn one student into nobody, or all but one into everybody.
    return { count, percent: count % of ? Math.min(Math.max(Math.round(count / of * 100), 1), 99) : count / of * 100 };
  }) };
}

/** Whether today's key gives the answer its score. Not known for problems, whose numbers differ, and dictations, where the teacher forgives mistakes. */
export const fitsKey = (question: Question, { answers }: Pick<AnalyticsAttempt, "answers">, cell: HeatCell) => typeof cell !== "number" ||
  question.type === "problem" || question.type === "dictation" || Math.abs(questionScore(question, answers?.[question.id]) - cell) < 1e-9;

/** A review stores only the total: it accepts an unscored answer when it is as high as full marks for all of those would make it, give or take rounding. */
function accepted({ cells, total }: HeatRow, { result }: AnalyticsAttempt, ids: string[], id: string): boolean {
  const points = (share: (cell: HeatCell, of: string) => number) =>
    (result?.per_question ?? []).reduce((sum, row) => sum + (row.points ?? 1) * share(cells[ids.indexOf(row.id)], row.id), 0);
  const possible = points(() => 1);
  // An answer worth nothing, or less than the rounding, leaves no trace in the total.
  const own = points((_, of) => of === id ? 1 : 0) / possible;
  return total !== null && own > 0 && total >= points((cell) => typeof cell === "number" ? cell : 1) / possible - Math.min(0.005, own / 2);
}
