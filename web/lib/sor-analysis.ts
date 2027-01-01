// The written analysis a teacher hands in after a СОР or a СОЧ. Nothing is graded here: the marks are the stored ones, the quality and the pass rate those of the class report.
import { analyzeVariant } from "./analytics";
import { BANDS, classReport, questionTitle, type Place, type ReportAttempt } from "./class-report";
import type { Dictionary } from "./i18n/dictionaries";
import { distinctTopic, variantLabel } from "./labels";
import { markList, type MarkGroup, type MarkWork } from "./mark-list";
import { mathPlain } from "./math-parts";
import { taskKey } from "./mistakes-test";
import { madeByShuffling } from "./question-difficulty";
import { shorten } from "./result-slips";
import { questionPoints, rubricIsStale } from "./rubric";
import { normalized } from "./scoring";
import { percentOf, teacherTotal } from "./topic-groups";
import type { TestRow } from "./types";

export type SorWork = ReportAttempt & MarkWork;
export type SorReport = ReturnType<typeof sorReport>;
export const SOR_FIELDS = ["difficulties", "reasons", "plan"] as const;
export type SorNotes = Record<"subject" | typeof SOR_FIELDS[number], string>;

/** The levels of the school form. `to` is for people: 39.5% is still below the next level. */
export const LEVELS = [{ name: "high", from: 85, to: 100 }, { name: "medium", from: 40, to: 84 }, { name: "low", from: 0, to: 39 }] as const;
/** From here on a criterion counts as achieved: the percentage of a "4", from which the quality is counted too. */
export const ACHIEVED = BANDS.find((band) => band.grade === 4)!.from;

/** Plain words for the paper and the copied text; empty when a formula or the {name} places of a problem would come out as code. */
const plain = (text: string) => /\{[A-Za-z]\w*\}/.test(text) ? "" : shorten((mathPlain(text) ?? "").replace(/\s+/g, " ").trim(), 160, false);

/** How the class did, weakest first: by the criteria of the table, else by topic, else by question. What several variants have in common is counted together. */
function sorItems(variants: TestRow["variants"], works: SorWork[], t: Dictionary) {
  const names = Object.keys(variants).filter((name) => works.some((work) => work.variant_name === name));
  const byCriteria = names.every((name) => questionPoints(variants[name]));
  const tags = names.flatMap((name) => variants[name].questions.map((question) => normalized(question.skill_tag)));
  const byTopic = !byCriteria && tags.every(Boolean) && new Set(tags).size > 1;
  const byId = new Map(works.map((work) => [work.id, work]));
  const shuffled = madeByShuffling(variants);
  const items = new Map<string, { name: string; text: string; places: Place[]; earned: number; possible: number; taken: number; graded: number }>();
  for (const variant of names) {
    const { questions, assessment } = variants[variant];
    // A dictation or an essay alone has nothing to compare.
    if (!byCriteria && !byTopic && questions.length < 2) continue;
    const data = analyzeVariant(variant, works, questions);
    for (const [column, { id, number, text }] of data.questions.entries()) {
      const question = questions.find((item) => item.id === id);
      const cells = data.rows.flatMap((row) => row.cells[column] === "absent" ? [] : [{ cell: row.cells[column], work: byId.get(row.attemptId)! }]);
      // The question is no longer in the test, or nobody has had it.
      if (!question || !cells.length) continue;
      const parts = byCriteria
        ? assessment!.rows.filter((row) => row.task === number && row.points > 0).map((row) => ({ name: row.criterion.trim() || row.descriptor.trim(), points: row.points }))
        : [{ name: byTopic ? question.skill_tag.trim() : "", points: 1 }];
      for (const { name, points } of parts) {
        const key = name ? normalized(name) : shuffled ? taskKey(question) : JSON.stringify([variant, id]);
        const item = items.get(key) ?? { name, text, places: [], earned: 0, possible: 0, taken: 0, graded: 0 };
        items.set(key, item);
        if (!item.places.some((place) => place.variant === variant && place.number === number)) item.places.push({ variant, number });
        for (const { cell, work } of cells) {
          // A total typed by the teacher is read as in the topics of the class analytics.
          const { byHand, allRight } = teacherTotal(work.result, work.percentage);
          const score = allRight ? 1 : byHand && work.result?.per_question?.find((row) => row.id === id)?.dictation ? null : cell;
          item.taken += 1;
          if (typeof score === "number") { item.graded += 1; item.earned += score * points; item.possible += points; }
        }
      }
    }
  }
  const all = [...items.values()].map(({ name, text, places, earned, possible, taken, graded }) => {
    const [place, ...also] = Object.keys(variants).length > 1 ? places : places.map(({ number }) => ({ number }));
    const title = questionTitle({ ...place, also }, t), own = [...new Set(places.map((item) => item.variant))];
    const label = name ? plain(name) || title : [title, plain(text)].filter(Boolean).join(": ");
    return {
      name: name && own.length < names.length ? `${label} (${own.map((variant) => variantLabel(variant, t)).join(", ")})` : label,
      // As in the class report: a few scores do not speak for the class when most works have only a total.
      percent: graded && graded * 2 >= taken ? percentOf({ earned, possible }) : null,
    };
  });
  const scored = all.flatMap(({ name, percent }) => percent === null ? [] : [{ percent, line: `${name} — ${percent}%` }]).sort((a, b) => a.percent - b.percent);
  return {
    hard: scored.filter((item) => item.percent < ACHIEVED).map((item) => item.line),
    strong: scored.filter((item) => item.percent >= ACHIEVED).sort((a, b) => b.percent - a.percent).map((item) => item.line),
    unscored: all.filter((item) => item.percent === null).map((item) => item.name),
    stale: names.some((name) => variants[name].assessment?.rows.length && rubricIsStale(variants[name])),
  };
}

/** The report for one class, or for everyone when the teacher chose so. The students are those of the marks for the journal: each once, with the latest work. */
export function sorReport(test: TestRow, works: SorWork[], groups: MarkGroup[], chosen: MarkGroup | undefined, t: Dictionary) {
  const rows = markList(works, groups, chosen, test.variants, t.testPage.topicsNoName);
  const newest = [...works].sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at));
  const own = rows.flatMap((row) => newest.find((work) => work.student_id === row.key) ?? []);
  const scope = chosen ? [chosen] : groups;
  // As in the marks for the journal, only from works whose every question has points of its own.
  const max = own.flatMap(({ result }) => result?.per_question?.length && result.per_question.every((row) => row.points !== undefined) ? result.per_question.reduce((sum, row) => sum + row.points!, 0) : []);
  const kinds = [...new Set(own.flatMap((work) => test.variants[work.variant_name]?.assessment?.kind ?? []))];
  const summary = classReport(test, own), pending = summary ? summary.pending : own.length;
  return {
    title: t.sor.title(kinds.length === 1 ? t.labels.assessmentKind[kinds[0]] : Object.values(t.labels.assessmentKind).join("/")),
    classes: scope.some((group) => !group.link)
      ? [...new Set(scope.map((group) => group.link ? t.testPage.linkNoClass.replace(/^[\s·]+/, "") : group.className || t.testPage.linkClassFallback))].join(", ") : "",
    dates: newest.filter((work) => own.includes(work)).map((work) => work.submitted_at).reverse(),
    wrote: own.length,
    // Only a class list, or a list of invited students, tells how many there are.
    listed: scope.length > 0 && scope.every((group) => group.members.length) ? rows.length : null,
    max: max.length ? [...new Set([Math.min(...max), Math.max(...max)])].join("–") : "",
    summary,
    // Said on paper too: without it the figures would pass for final.
    pending: pending > 0 ? `${t.sor.preliminary} ${t.classReport.pending(pending)}` : "",
    levels: LEVELS.map(({ name, from, to }) => ({
      name: t.sor.level[name], range: `(${from}–${to}%)`,
      students: rows.filter(({ percentage }) => percentage !== null && percentage >= from && percentage < to + 1).map((row) => row.name),
    })),
    // The same works as in the levels: those with a final result.
    ...sorItems(test.variants, own.filter((work) => typeof work.percentage === "number"), t),
  };
}

/** The top of the form. An empty value is a line to fill in by hand. */
export function sorFacts({ classes, dates, wrote, listed, max, summary }: SorReport, test: TestRow, subject: string, t: Dictionary, date: (value: string) => string) {
  const p = t.testPage, r = t.classReport, title = test.title.trim(), topic = distinctTopic(test.topic, title);
  const share = (grades: string, { percent, count }: { percent: number; count: number }) => `${percent}% (${r.shareNote(grades, count, summary!.counted)})`;
  return [
    [t.print.className, classes || String(test.grade_level || "").trim()], [t.sor.subject, subject.trim()], [p.testTitle, title], topic && [t.create.topic, topic],
    [t.sor.date, [...new Set([dates[0], dates[dates.length - 1]].map((day) => date(day)))].join(" – ")],
    [t.sor.wrote, listed === null ? String(wrote) : p.boardPosition(wrote, listed)], max && [t.markList.maxPoints, max],
    ...(summary ? [[r.quality, share("4–5", summary.quality)], [r.passed, share("3–5", summary.passed)]] : []),
  ].filter((fact) => typeof fact !== "string");
}

/** What was achieved and what was hard, without the empty lists. */
export const sorLists = ({ strong, hard, unscored }: SorReport, t: Dictionary) =>
  [{ title: t.sor.strong(ACHIEVED), lines: strong }, { title: t.sor.hard(ACHIEVED), lines: hard }, { title: t.sor.unscored, lines: unscored }].filter(({ lines }) => lines.length);

/** Plain text for Word. */
export function sorText(report: SorReport, test: TestRow, notes: SorNotes, t: Dictionary, date: (value: string) => string): string {
  const line = "____________________";
  return [
    [report.title, ...sorFacts(report, test, notes.subject, t, date).map(([name, value]) => `${name}: ${value || line}`), report.pending],
    [t.sor.levels, ...report.levels.map(({ name, range, students }) => [`${name} ${range}: ${t.classReport.students(students.length)}`, students.join(", ")].filter(Boolean).join(" — "))],
    ...sorLists(report, t).map(({ title, lines }) => [title, ...lines.map((text, i) => `${i + 1}. ${text}`)]),
    ...SOR_FIELDS.map((field) => [t.sor.fields[field], notes[field].trim() || line]),
  ].map((block) => block.filter(Boolean).join("\n")).join("\n\n");
}
