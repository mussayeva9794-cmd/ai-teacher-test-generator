// Topics to repeat over all tests of a class. Marks count as in the per-test tool (topic-groups.ts), with two differences: only what
// the work itself stored is used, so there is no rescoring of old reviewed works without auto_score and no label from today's test.

import { classProgress, type ProgressAttempt, type ProgressMember } from "./progress";
import { printedName } from "./progress-export";
import { normalized } from "./scoring";
import { belowHalf, percentOf, teacherTotal, type Points } from "./topic-groups";

type StoredAnswer = { skill_tag?: unknown; score?: unknown; auto_score?: unknown; requires_manual_review?: unknown; points?: unknown; dictation?: unknown } | null;
/** One work with only the parts of its result that the topics need. */
export type TopicWork = ProgressAttempt & { per_question: StoredAnswer[] | null; manually_reviewed_by: string | null; per_question_scoring: string | null };

// tests and answers: what the percentage rests on. students: how many have scored answers. weak: those with less than half of the points.
export type ClassTopic = { name: string; percent: number; tests: number; answers: number; students: number; weak: string[] };
// topics: those some student needs again. fine: nobody is below half, whatever the percentage. few: topics with too little data to judge; minStudents is smaller only for a class that small. unscored: answers without a score of their own.
export type ClassTopicsData = { works: number; topics: ClassTopic[]; fine: ClassTopic[]; few: ClassTopic[]; minStudents: number; unscored: number; unlabelled: boolean; fullMarks: boolean; truncated?: boolean };

export const MIN_ANSWERS = 10;
const MIN_STUDENTS = 3;

/** Labels that differ only in case, spaces or final punctuation are one topic. */
const topicKey = (name: string) => normalized(name).replace(/[\s.,;:!?…]+$/u, "");

/** Weakest topic first. works: oldest first, so a student's latest work on a test counts, as in the class progress. */
export function classTopics(members: ProgressMember[], works: TopicWork[], names: Map<string, string> = new Map()): ClassTopicsData {
  const { rows } = classProgress(members, [], [], names);
  const shown = new Map(rows.map((row) => [row.email, printedName(row, rows)]));
  const people = new Map(members.flatMap(({ student_id, email }) => student_id ? [[student_id, shown.get(email)!]] : []));
  const latest = new Map(works.filter((work) => people.has(work.student_id)).map((work) => [`${work.student_id}:${work.test_id}`, work]));
  const found = new Map<string, { name: string; tests: Set<string>; answers: number; students: Map<string, Points> }>();
  let unscored = 0, unlabelled = false, fullMarks = false;
  for (const work of latest.values()) {
    const { byHand, allRight } = teacherTotal(work, work.percentage);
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
      if (score === null) { unscored += 1; continue; }
      const topic = found.get(key) ?? { name, tests: new Set(), answers: 0, students: new Map() };
      found.set(key, topic);
      topic.tests.add(work.test_id);
      topic.answers += 1;
      const before = topic.students.get(work.student_id);
      topic.students.set(work.student_id, { earned: (before?.earned ?? 0) + score * possible, possible: (before?.possible ?? 0) + possible });
    }
  }
  const minStudents = Math.min(MIN_STUDENTS, members.length);
  const list = [...found.values()].map(({ name, tests, answers, students }) => {
    const total = [...students.values()].reduce((sum, own) => ({ earned: sum.earned + own.earned, possible: sum.possible + own.possible }));
    return {
      share: total.earned / total.possible,
      topic: {
        name, percent: percentOf(total), tests: tests.size, answers, students: students.size,
        weak: [...students].filter(([, own]) => belowHalf(own)).map(([id]) => people.get(id)!).sort((a, b) => a.localeCompare(b, "kk")),
      },
    };
  }).sort((a, b) => a.share - b.share || a.topic.name.localeCompare(b.topic.name, "kk")).map(({ topic }) => topic);
  const few = list.filter((topic) => topic.answers < MIN_ANSWERS || topic.students < minStudents);
  const enough = list.filter((topic) => !few.includes(topic));
  return { works: latest.size, topics: enough.filter((topic) => topic.weak.length), fine: enough.filter((topic) => !topic.weak.length), few, minStudents, unscored, unlabelled, fullMarks };
}
