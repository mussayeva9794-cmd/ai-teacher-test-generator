import { analyzeVariant, type AnalyticsAttempt } from "./analytics";
import type { Dictionary } from "./i18n/dictionaries";
import { normalized } from "./scoring";
import type { TestRow } from "./types";

// students: those with less than half of the topic's points. unscored: answers without a score of their own, left out of every figure.
// questions: how many of them one student had, a range when the variants differ.
export type TopicGroup = { key: string; name: string; percent: number | null; questions: string; graded: number; unscored: number; students: string[] };
// fullMarks: a total of 100% set by the teacher overruled some automatic mark.
export type TopicGroups = { groups: TopicGroup[]; rest: TopicGroup[]; unlabelled: boolean; fullMarks: boolean };

type Work = AnalyticsAttempt & { student_id?: string };
export type Points = { earned: number; possible: number };

/** 100% only when no point was lost, 0% only when none was earned. */
export const percentOf = ({ earned, possible }: Points) => possible - earned < 1e-9 ? 100 : earned < 1e-9 ? 0 : Math.min(Math.max(Math.round(earned / possible * 100), 1), 99);

/** The students who need the topic again. */
export const belowHalf = ({ earned, possible }: Points) => earned < possible / 2 - 1e-9;

/** As on the result slips: full marks from the teacher overrule the automatic ones, and a dictation is judged only in the total. */
export function teacherTotal(result: { manually_reviewed_by?: string | null; per_question_scoring?: string | null } | null | undefined, percentage?: number | null) {
  const byHand = Boolean(result?.manually_reviewed_by) || result?.per_question_scoring === "unscored";
  return { byHand, allRight: byHand && percentage === 100 };
}

/**
 * Which topics to repeat and with whom, over all variants together, weakest topic first. The scores are those of the
 * class analytics, and every work counts, as there. Null when topics say nothing more than the overall result.
 */
export function topicGroups(variants: TestRow["variants"], attempts: Work[], noName: string): TopicGroups | null {
  const topics = new Map<string, { name: string; counts: Set<number>; unscored: number; students: Map<string, Points> }>();
  const works = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const personOf = (work: Work) => work.student_id ?? work.id;
  let unlabelled = false, fullMarks = false;
  for (const [variant, { questions }] of Object.entries(variants)) {
    const data = analyzeVariant(variant, attempts, questions);
    const today = new Map(questions.map((question) => [question.id, question.skill_tag]));
    for (const row of data.rows) {
      const work = works.get(row.attemptId)!;
      const stored = new Map((work.result?.per_question ?? []).map((item) => [item.id, item]));
      const { byHand, allRight } = teacherTotal(work.result, work.percentage);
      const counts = new Map<string, number>();
      row.cells.forEach((cell, column) => {
        if (cell === "absent") return;
        const { id } = data.questions[column];
        const item = stored.get(id), points = item?.points ?? 1;
        // A task worth no points in the table of a СОР/СОЧ has nothing to add.
        if (points <= 0) return;
        // The label as it was when the work was graded; today's one for works saved without it.
        const name = (item?.skill_tag || today.get(id) || "").replace(/\s+/g, " ").trim();
        if (!name) { unlabelled = true; return; }
        const key = normalized(name);
        const topic = topics.get(key) ?? { name, counts: new Set(), unscored: 0, students: new Map() };
        topics.set(key, topic);
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (allRight && cell !== 1) fullMarks = true;
        const score = allRight ? 1 : byHand && item?.dictation ? null : cell;
        if (score === null) { topic.unscored += 1; return; }
        const own = topic.students.get(personOf(work)) ?? { earned: 0, possible: 0 };
        topic.students.set(personOf(work), { earned: own.earned + score * points, possible: own.possible + points });
      });
      for (const [key, count] of counts) topics.get(key)!.counts.add(count);
    }
  }
  if (topics.size + Number(unlabelled) < 2 || !topics.size) return null;

  const people = new Map(attempts.map((work) => [personOf(work), work]));
  const namesakes = new Map<string, number>();
  for (const { student_name } of people.values()) namesakes.set(normalized(student_name), (namesakes.get(normalized(student_name)) ?? 0) + 1);
  const label = (person: string) => {
    const { student_name, student_email } = people.get(person)!;
    const name = student_name?.trim();
    // Namesakes are told apart by email.
    const twin = namesakes.get(normalized(name))! > 1;
    return !name ? student_email || noName : twin && student_email ? `${name} (${student_email})` : name;
  };
  const list = [...topics].map(([key, { name, counts, unscored, students }]) => {
    const total = [...students.values()].reduce((sum, own) => ({ earned: sum.earned + own.earned, possible: sum.possible + own.possible }), { earned: 0, possible: 0 });
    const range = [...new Set([Math.min(...counts), Math.max(...counts)])];
    return {
      key, name, unscored, questions: range.join("–"), graded: students.size, share: total.possible ? total.earned / total.possible : 2,
      percent: total.possible ? percentOf(total) : null,
      students: [...students].filter(([, own]) => belowHalf(own)).map(([person]) => label(person)).sort((a, b) => a.localeCompare(b, "kk")),
    };
  }).sort((a, b) => a.share - b.share || a.name.localeCompare(b.name, "kk")).map(({ share: _share, ...topic }) => topic);
  return { groups: list.filter((topic) => topic.students.length), rest: list.filter((topic) => !topic.students.length), unlabelled, fullMarks };
}

/** The figures of one topic, a line each. */
export const topicLines = (topic: TopicGroup, { testPage: p }: Dictionary) => [
  p.topicsClass(topic.percent ?? 0, topic.questions), p.topicsBelow(topic.students.length, topic.graded),
  ...(topic.unscored ? [p.topicsUnscored(topic.unscored)] : []),
];

/** What the groups leave out: topics nobody needs to repeat, those not graded yet, questions without a topic; and where the marks differ from the heat map. */
export function topicNotes({ rest, unlabelled, fullMarks }: TopicGroups, { testPage: p }: Dictionary): string[] {
  const fine = rest.filter((topic) => topic.percent !== null), waiting = rest.filter((topic) => topic.percent === null);
  const unscored = fine.reduce((sum, topic) => sum + topic.unscored, 0);
  return [
    fine.length > 0 && `${p.topicsRest} ${fine.map(({ name, percent }) => `${name} (${percent}%)`).join(", ")}.${unscored ? ` ${p.topicsUnscored(unscored)}.` : ""}`,
    waiting.length > 0 && `${p.topicsWaiting} ${waiting.map(({ name }) => name).join(", ")}.`,
    unlabelled && p.topicsUnlabelled,
    fullMarks && p.topicsFullMarks,
  ].filter((note) => note !== false);
}

/** Plain text for a lesson plan or a message. */
export const topicText = (data: TopicGroups, title: string, t: Dictionary) => [
  [t.testPage.topicsTitle, title.trim() && t.shareMessage.test(title.trim())].filter(Boolean).join("\n"),
  ...data.groups.map((topic) => [topic.name, ...topicLines(topic, t), topic.students.join(", ")].join("\n")),
  ...topicNotes(data, t),
].join("\n\n");
