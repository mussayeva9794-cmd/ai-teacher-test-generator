// Topics to repeat over all tests of a class. Marks count as in the per-test tool (topic-groups.ts), with two differences: only what
// the work itself stored is used, so there is no rescoring of old reviewed works without auto_score and no label from today's test.

import { MIN_GAP, noticeable } from "./class-compare";
import { classProgress, type ProgressAttempt, type ProgressMember } from "./progress";
import { printedName } from "./progress-export";
import { normalized } from "./scoring";
import { belowHalf, percentOf, teacherTotal, type Points } from "./topic-groups";

type StoredAnswer = { id?: unknown; skill_tag?: unknown; score?: unknown; auto_score?: unknown; requires_manual_review?: unknown; points?: unknown; dictation?: unknown } | null;
/** One work with only the parts of its result that the topics need. */
export type TopicWork = ProgressAttempt & { per_question: StoredAnswer[] | null; manually_reviewed_by: string | null; per_question_scoring: string | null };

/** A test and the id of a question in it; variants share ids. */
export type QuestionRef = [test: string, question: string];
/** The same students in two tests on a topic, percents of its points. unsure: the figures are far apart, but so few answers may differ by chance. */
export type TopicChange = { kind: "better" | "worse" | "same" | "unsure"; before: number; after: number; from: string; to: string };
// hard: what the class lost most points on, worst first, for the warm-up; only in `topics`.
// change: the first and the latest test with enough data, when the same students can be compared.
// tests and answers: what the percentage rests on. students: how many have scored answers. weak: those with less than half of the points.
export type ClassTopic = { name: string; percent: number; tests: number; answers: number; students: number; weak: string[]; hard?: QuestionRef[]; change?: TopicChange };
// topics: those some student needs again. fine: nobody is below half, whatever the percentage. few: topics with too little data to judge; minStudents is smaller only for a class that small. unscored: answers without a score of their own.
export type ClassTopicsData = { works: number; topics: ClassTopic[]; fine: ClassTopic[]; few: ClassTopic[]; minStudents: number; unscored: number; unlabelled: boolean; fullMarks: boolean; truncated?: boolean };

export const MIN_ANSWERS = 10;
const MIN_STUDENTS = 3;
const MAX_HARD = 12;
/** The largest share of works with an unscored answer on a topic with which a test is still compared. */
const MAX_INCOMPLETE = 0.1;

/** One student's scored answers on a topic in one test. */
type Part = Points & { answers: number; at: string };
const add = (a: Points, b: Points): Points => ({ earned: a.earned + b.earned, possible: a.possible + b.possible });
const answersIn = (parts: Part[]) => parts.reduce((sum, { answers }) => sum + answers, 0);
/** The calendar day in Kazakhstan, as the teacher sees it on the page. */
const dayOf = (time: string) => new Date(time).toLocaleDateString("en-CA", { timeZone: "Asia/Almaty" });
const byTime = (a: string, b: string) => Date.parse(a) - Date.parse(b);

/** Labels that differ only in case, spaces or final punctuation are one topic. */
export const topicKey = (name: string) => normalized(name).replace(/[\s.,;:!?…]+$/u, "");

/**
 * How a topic went in the first and in the latest test that say enough about the class: each needs the answers and students a topic
 * needs to be judged at all, and at least half of everyone who has answered on it (total). Undefined when there are no such two.
 */
function topicChange(tests: Map<string, Part>[], total: number, minStudents: number): TopicChange | undefined {
  const enough = (parts: Part[]) => parts.length >= minStudents && parts.length * 2 >= total && answersIn(parts) >= MIN_ANSWERS;
  // A test is dated by the middle one of the works that count, so one late or repeated work does not move it.
  const taken = tests.filter((parts) => enough([...parts.values()])).map((parts) => {
    const times = [...parts.values()].map(({ at }) => at).sort(byTime);
    return { parts, date: times[Math.floor(times.length / 2)] };
  }).sort((a, b) => byTime(a.date, b.date));
  const first = taken[0], last = taken[taken.length - 1];
  // Two tests on one day show no change over time.
  if (!first || dayOf(first.date) === dayOf(last.date)) return undefined;
  // Only students who wrote both, in this order.
  const both = [...first.parts].flatMap(([student, before]) => {
    const after = last.parts.get(student);
    return after && byTime(before.at, after.at) < 0 ? [{ before, after }] : [];
  });
  const earlier = both.map(({ before }) => before), later = both.map(({ after }) => after);
  if (!enough(earlier) || !enough(later)) return undefined;
  const [before, after] = [earlier, later].map((parts) => percentOf(parts.reduce<Points>(add, { earned: 0, possible: 0 })));
  const gap = Math.abs(after - before);
  const kind = gap < MIN_GAP ? "same" : gap < noticeable(answersIn(earlier), answersIn(later), 2) ? "unsure" : after > before ? "better" : "worse";
  return { kind, before, after, from: first.date, to: last.date };
}

/** Weakest topic first. works: oldest first, so a student's latest work on a test counts, as in the class progress. */
export function classTopics(members: ProgressMember[], works: TopicWork[], names: Map<string, string> = new Map()): ClassTopicsData {
  const { rows } = classProgress(members, [], [], names);
  const shown = new Map(rows.map((row) => [row.email, printedName(row, rows)]));
  const people = new Map(members.flatMap(({ student_id, email }) => student_id ? [[student_id, shown.get(email)!]] : []));
  const latest = new Map(works.filter((work) => people.has(work.student_id)).map((work) => [`${work.student_id}:${work.test_id}`, work]));
  const found = new Map<string, { name: string; tests: Map<string, Map<string, Part>>; answers: number; students: Map<string, Points>; lost: Map<string, { ref: QuestionRef; sum: number }> }>();
  // By topic and test: works with an answer on the topic that has no score of its own.
  const incompleteWorks = new Map<string, Map<string, number>>();
  let unscored = 0, unlabelled = false, fullMarks = false;
  for (const work of latest.values()) {
    const { byHand, allRight } = teacherTotal(work, work.percentage);
    const incomplete = new Set<string>();
    for (const item of Array.isArray(work.per_question) ? work.per_question : []) {
      const possible = typeof item?.points === "number" ? item.points : 1;
      if (!item || possible <= 0) continue;
      const name = String(item.skill_tag ?? "").replace(/\s+/g, " ").trim(), key = topicKey(name);
      if (!key) { unlabelled = true; continue; }
      // A teacher's total keeps the automatic marks in auto_score; an answer with neither is left out, never taken for zero.
      const mark = [item.score, item.auto_score].find((value) => typeof value === "number");
      const own = item.requires_manual_review === true || mark === undefined ? null : mark;
      if (allRight && own !== 1) fullMarks = true;
      const score = allRight ? 1 : byHand && item.dictation ? null : own;
      if (score === null) { unscored += 1; incomplete.add(key); continue; }
      const topic = found.get(key) ?? { name, tests: new Map(), answers: 0, students: new Map(), lost: new Map() };
      found.set(key, topic);
      const inTest = topic.tests.get(work.test_id) ?? new Map<string, Part>(), part = inTest.get(work.student_id);
      const points = { earned: score * possible, possible };
      topic.tests.set(work.test_id, inTest.set(work.student_id, { ...(part ? add(part, points) : points), answers: (part?.answers ?? 0) + 1, at: work.submitted_at }));
      topic.answers += 1;
      if (typeof item.id === "string" && !item.dictation) {
        const ref: QuestionRef = [work.test_id, item.id], key = ref.join(" ");
        topic.lost.set(key, { ref, sum: (topic.lost.get(key)?.sum ?? 0) + 1 - score });
      }
      const before = topic.students.get(work.student_id);
      topic.students.set(work.student_id, before ? add(before, points) : points);
    }
    // Such a work is not compared over time on the topic: its scored part alone could look better or worse than the whole.
    for (const key of incomplete) {
      found.get(key)?.tests.get(work.test_id)?.delete(work.student_id);
      const byTest = incompleteWorks.get(key) ?? new Map<string, number>();
      incompleteWorks.set(key, byTest.set(work.test_id, (byTest.get(work.test_id) ?? 0) + 1));
    }
  }
  const minStudents = Math.min(MIN_STUDENTS, members.length);
  const list = [...found].map(([key, { name, tests, answers, students }]) => {
    // Exact and blank answers are scored at once; the others wait for the teacher and keep no score of their own when only a total is
    // entered. So the complete works are no fair sample of the class: with more than a few incomplete ones the whole test is left out.
    const scored = [...tests].filter(([test, parts]) => {
      const incomplete = incompleteWorks.get(key)?.get(test) ?? 0;
      return incomplete <= (parts.size + incomplete) * MAX_INCOMPLETE;
    }).map(([, parts]) => parts);
    const total = [...students.values()].reduce(add);
    return {
      share: total.earned / total.possible,
      topic: {
        name, percent: percentOf(total), tests: tests.size, answers, students: students.size,
        weak: [...students].filter(([, own]) => belowHalf(own)).map(([id]) => people.get(id)!).sort((a, b) => a.localeCompare(b, "kk")),
        change: topicChange(scored, students.size, minStudents),
      },
    };
  }).sort((a, b) => a.share - b.share || a.topic.name.localeCompare(b.topic.name, "kk")).map(({ topic }) => topic);
  const few = list.filter((topic) => topic.answers < MIN_ANSWERS || topic.students < minStudents);
  const enough = list.filter((topic) => !few.includes(topic));
  const hard = ({ name }: ClassTopic) => [...found.get(topicKey(name))!.lost.values()].sort((a, b) => b.sum - a.sum).slice(0, MAX_HARD).map(({ ref }) => ref);
  return { works: latest.size, topics: enough.filter((topic) => topic.weak.length).map((topic) => ({ ...topic, hard: hard(topic) })), fine: enough.filter((topic) => !topic.weak.length), few, minStudents, unscored, unlabelled, fullMarks };
}
