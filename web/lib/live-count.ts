import type { ClassRow } from "./types";

export type LiveCount = { submitted: number; total: number | null };

/**
 * How many students have submitted by one link, and out of how many when that is known.
 * A class is counted by its present list: a student removed from it leaves both numbers, one added joins the total.
 */
export function liveCount(students: readonly string[], members: ClassRow["web_class_members"] | undefined, emails: readonly string[] = []): LiveCount {
  const done = new Set(students);
  if (members?.length) return { submitted: members.filter((member) => member.student_id && done.has(member.student_id)).length, total: members.length };
  const listed = new Set(emails).size;
  // Without a class or a list, or with more students than listed, the total is unknown.
  return { submitted: done.size, total: listed && listed >= done.size ? listed : null };
}

/** The wait before the next question to the server: longer after every failure in a row but the first. */
export const nextPoll = (failures: number) => Math.min(12_000 * 2 ** Math.max(0, failures - 1), 60_000);
