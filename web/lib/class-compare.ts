import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import { questionVersions } from "./board-review";
import type { Place } from "./class-report";
import { taskKey } from "./mistakes-test";
import { madeByShuffling } from "./question-difficulty";
import type { ClassRow, TestRow } from "./types";

type Work = AnalyticsAttempt & { link_id: string };
// average: of the checked works only, with two decimals like the average above the results.
export type ComparedClass = { id: string; name: string; works: number; checked: number; average: number | null };
// taken: answers to the question, graded: those with a score. few: too few of them to judge the class by.
export type ClassResult = { id: string; name: string; percent: number | null; graded: number; taken: number; few: boolean };
// gap: in percentage points, zero unless it is noticeable. repeat: names of the classes that need the question again.
export type ComparedQuestion = Place & { also: Place[]; text: string; classes: ClassResult[]; gap: number; repeat: string[] };

/** Graded answers each class needs before it may be called weaker, and the smallest difference worth a word. */
export const MIN_ANSWERS = 5, MIN_GAP = 20;
/** The fewer answers, the more a percentage swings by chance: one and a half standard errors at their widest. 20 points for two classes of 28, 47 for two of five. */
const noticeable = (a: number, b: number) => Math.max(MIN_GAP, 75 * Math.sqrt(1 / a + 1 / b));
const WEAK = 50;

/**
 * The classes that took one test side by side; null until two of them have checked works. A class is the class of the link.
 * Scores are those of the class analytics. A question is compared only between works that had the same version of it.
 */
export function compareClasses(variants: TestRow["variants"], attempts: Work[], links: { id: string; class_id: string | null }[], rows: Pick<ClassRow, "id" | "name">[]) {
  const classOf = new Map(links.map((link) => [link.id, link.class_id]));
  const works = new Map(attempts.map((work) => [work.id, work]));
  const classes = rows.flatMap(({ id, name }): ComparedClass[] => {
    const own = attempts.filter((work) => classOf.get(work.link_id) === id);
    const checked = own.flatMap(({ percentage }) => typeof percentage === "number" ? [Math.round(percentage * 100)] : []);
    return own.length ? [{ id, name, works: own.length, checked: checked.length, average: checked.length ? Math.round(checked.reduce((sum, value) => sum + value, 0) / checked.length) / 100 : null }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, "kk", { numeric: true }));
  if (classes.filter((row) => row.checked).length < 2) return null;

  const compared = new Set(classes.map((row) => row.id));
  const made = madeByShuffling(variants), names = Object.keys(variants);
  const tasks = new Map<string, { places: Place[]; text: string; cells: Map<string, (number | null)[]> }>();
  for (const variant of names) {
    const { questions } = variants[variant];
    const data = analyzeVariant(variant, attempts, questions);
    // A work of one question (a dictation, an essay) has nothing to add to the average.
    if (data.questions.length < 2) continue;
    const today = questionVersions(questions);
    data.questions.forEach(({ id, number, text }, column) => {
      const question = questions.find((item) => item.id === id);
      for (const { attemptId, cells } of data.rows) {
        const work = works.get(attemptId)!, cell = cells[column], own = classOf.get(work.link_id) ?? "";
        if (cell === "absent" || !compared.has(own)) continue;
        const version = work.versions?.[id] ?? today[id], current = Boolean(question) && version === today[id];
        // Variants made by shuffling share their questions; otherwise the same id may stand for different ones.
        const key = made && current ? taskKey(question!) : JSON.stringify([variant, id, version]);
        let task = tasks.get(key);
        if (!task) tasks.set(key, task = { places: [], text: current ? text : "", cells: new Map() });
        if (!task.places.some((place) => place.variant === variant && place.number === number)) task.places.push({ variant, number });
        const answers = task.cells.get(own);
        if (answers) answers.push(cell); else task.cells.set(own, [cell]);
      }
    });
  }

  const shared = [...tasks.values()].filter((task) => task.cells.size > 1);
  const questions = shared.map(({ places, text, cells }): ComparedQuestion => {
    const results = classes.filter(({ id }) => cells.has(id)).map(({ id, name }): ClassResult => {
      const all = cells.get(id)!, scores = all.filter((cell) => cell !== null), graded = scores.length;
      return {
        id, name, graded, taken: all.length, percent: graded ? Math.round(scores.reduce((sum, score) => sum + score, 0) / graded * 100) : null,
        // As in the results summary, the few scored answers among many unscored ones do not speak for the class.
        few: graded < MIN_ANSWERS || graded * 2 < all.length,
      };
    });
    const sure = results.filter((row) => !row.few);
    const behind = (row: ClassResult) => Math.max(0, ...sure.map((other) => other.percent! - row.percent!).filter((gap, i) => gap >= noticeable(row.graded, sure[i].graded)));
    const gap = Math.max(0, ...sure.map(behind));
    const everywhere = sure.length > 1 && results.every((row) => row.percent !== null && row.percent < WEAK);
    const repeat = gap || everywhere ? sure.filter((row) => behind(row) || row.percent! < WEAK).map((row) => row.name) : [];
    const [place, ...also] = places.map(({ variant, number }) => ({ variant: names.length > 1 ? variant : undefined, number }));
    return { ...place, also, text, classes: results, gap, repeat };
  });
  return {
    classes, questions,
    // Works by links without a class, or whose class is unknown.
    outside: attempts.length - classes.reduce((sum, row) => sum + row.works, 0),
    differ: questions.filter((question) => question.gap).sort((a, b) => b.gap - a.gap),
    everywhere: questions.filter((question) => !question.gap && question.repeat.length),
    // Some questions were answered by one class only: another variant, or an edit between the links.
    apart: shared.length < tasks.size,
    // Whether any question has enough answers in two classes to judge by.
    judged: questions.some((question) => question.classes.filter((row) => !row.few).length > 1),
  };
}
