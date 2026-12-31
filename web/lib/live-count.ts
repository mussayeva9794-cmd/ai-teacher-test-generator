import { clean } from "./not-submitted";
import type { ClassRow } from "./types";

export type LiveCount = { submitted: number; total: number | null };
export type Account = { student_id: string | null; email: string };

/**
 * How many students have submitted, and out of how many when that is known.
 * A class is counted by its present list, as in "who has not submitted": by account, or by the email of an
 * account not tied to the list yet. A student removed from the class leaves both numbers, one added joins the total.
 */
export function liveCount(students: readonly string[], members?: ClassRow["web_class_members"], accounts: readonly Account[] = [], emails: readonly string[] = []): LiveCount {
  const done = new Set(students);
  if (members) {
    const by = new Set(accounts.flatMap((account) => account.student_id && done.has(account.student_id) ? [clean(account.email)] : []));
    return { submitted: members.filter((member) => (member.student_id && done.has(member.student_id)) || by.has(clean(member.email))).length, total: members.length || null };
  }
  const listed = new Set(emails).size;
  // Without a class or a list, or with more students than listed, the total is unknown.
  return { submitted: done.size, total: listed && listed >= done.size ? listed : null };
}

/** The wait before the next question to the server: longer after every failure in a row but the first. */
export const nextPoll = (failures: number) => Math.min(12_000 * 2 ** Math.max(0, failures - 1), 60_000);
