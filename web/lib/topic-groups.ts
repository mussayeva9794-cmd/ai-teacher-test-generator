import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import type { Dictionary } from "./i18n/dictionaries";
import { normalized } from "./scoring";
import type { TestRow } from "./types";

// students: those with less than half of the topic's points. unscored: answers without a score of their own, left out of every figure.
// questions: how many of them one student had, a range when the variants differ.
export type TopicGroup = { key: string; name: string; percent: number | null; questions: string; graded: number; unscored: number; students: string[] };
export type TopicGroups = { groups: TopicGroup[]; rest: TopicGroup[]; unlabelled: boolean };

type Work = AnalyticsAttempt & { student_id?: string };
type Points = { earned: number; possible: number };

/** 100% only when no point was lost, 0% only when none was earned. */
const percentOf = ({ earned, possible }: Points) => possible - earned < 1e-9 ? 100 : earned < 1e-9 ? 0 : Math.min(Math.max(Math.round(earned / possible * 100), 1), 99);

/**
 * Which topics to repeat and with whom, over all variants together, weakest topic first. The scores are those of the
 * class analytics, and every work counts, as there. Null when topics say nothing more than the overall result.
 */
export function topicGroups(variants: TestRow["variants"], attempts: Work[], noName: string): TopicGroups | null {
  const topics = new Map<string, { name: string; counts: Set<number>; unscored: number; students: Map<string, Points> }>();
  const works = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const personOf = (work: Work) => work.student_id ?? work.id;
  let unlabelled = false;
  for (const [variant, { questions }] of Object.entries(variants)) {
    const data = analyzeVariant(variant, attempts, questions);
    const today = new Map(questions.map((question) => [question.id, question.skill_tag]));
    for (const row of data.rows) {
      const work = works.get(row.attemptId)!;
      const stored = new Map((work.result?.per_question ?? []).map((item) => [item.id, item]));
      // Full marks from the teacher overrule the marks of the automatic check, as on the result slips.
      const allRight = Boolean(work.result?.manually_reviewed_by) && work.percentage === 100;
      const counts = new Map<string, number>();
      row.cells.forEach((cell, column) => {
        if (cell === "absent") return;
        const { id } = data.questions[column];
        // The label as it was when the work was graded; today's one for works saved without it.
        const name = (stored.get(id)?.skill_tag || today.get(id) || "").replace(/\s+/g, " ").trim();
        if (!name) { unlabelled = true; return; }
        const key = normalized(name);
        const topic = topics.get(key) ?? { name, counts: new Set(), unscored: 0, students: new Map() };
        topics.set(key, topic);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const score = allRight ? 1 : cell, points = stored.get(id)?.points ?? 1;
        if (score === null) { topic.unscored += 1; return; }
        // A task worth no points in the table of a СОР/СОЧ has nothing to add.
        if (points <= 0) return;
        const own = topic.students.get(personOf(work)) ?? { earned: 0, possible: 0 };
        topic.students.set(personOf(work), { earned: own.earned + score * points, possible: own.possible + points });
      });
      for (const [key, count] of counts) topics.get(key)!.counts.add(count);
    }
  }
  if (topics.size + Number(unlabelled) < 2 || !topics.size) return null;

  const people = new Map(attempts.map((work) => [personOf(work), work]));
  const label = (person: string) => {
    const { student_name, student_email } = people.get(person)!;
    const name = student_name?.trim();
    // Namesakes are told apart by email.
    const twin = [...people].some(([other, work]) => other !== person && normalized(work.student_name) === normalized(name));
    return !name ? student_email || noName : twin && student_email ? `${name} (${student_email})` : name;
  };
  const list = [...topics].map(([key, { name, counts, unscored, students }]) => {
    const total = [...students.values()].reduce((sum, own) => ({ earned: sum.earned + own.earned, possible: sum.possible + own.possible }), { earned: 0, possible: 0 });
    const range = [...new Set([Math.min(...counts), Math.max(...counts)])];
    return {
      key, name, unscored, questions: range.join("–"), graded: students.size, share: total.possible ? total.earned / total.possible : 2,
      percent: total.possible ? percentOf(total) : null,
      students: [...students].filter(([, { earned, possible }]) => earned < possible / 2 - 1e-9).map(([person]) => label(person)).sort((a, b) => a.localeCompare(b, "kk")),
    };
  }).sort((a, b) => a.share - b.share || a.name.localeCompare(b.name, "kk")).map(({ share: _share, ...topic }) => topic);
  return { groups: list.filter((topic) => topic.students.length), rest: list.filter((topic) => !topic.students.length), unlabelled };
}

/** The figures of one topic, a line each. */
export const topicLines = (topic: TopicGroup, { testPage: p }: Dictionary) => [
  p.topicsClass(topic.percent ?? 0, topic.questions), p.topicsBelow(topic.students.length, topic.graded),
  ...(topic.unscored ? [p.topicsUnscored(topic.unscored)] : []),
];

/** What the groups leave out: topics nobody needs to repeat, those not graded yet, questions without a topic. */
export function topicNotes({ rest, unlabelled }: TopicGroups, { testPage: p }: Dictionary): string[] {
  const fine = rest.filter((topic) => topic.percent !== null), waiting = rest.filter((topic) => topic.percent === null);
  const unscored = fine.reduce((sum, topic) => sum + topic.unscored, 0);
  return [
    fine.length > 0 && `${p.topicsRest} ${fine.map(({ name, percent }) => `${name} (${percent}%)`).join(", ")}.${unscored ? ` ${p.topicsUnscored(unscored)}.` : ""}`,
    waiting.length > 0 && `${p.topicsWaiting} ${waiting.map(({ name }) => name).join(", ")}.`,
    unlabelled && p.topicsUnlabelled,
  ].filter((note) => note !== false);
}

/** Plain text for a lesson plan or a message. */
export const topicText = (data: TopicGroups, title: string, t: Dictionary) => [
  [t.testPage.topicsTitle, title.trim() && t.shareMessage.test(title.trim())].filter(Boolean).join("\n"),
  ...data.groups.map((topic) => [topic.name, ...topicLines(topic, t), topic.students.join(", ")].join("\n")),
  ...topicNotes(data, t),
].join("\n\n");
