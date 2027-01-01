import type { ClassRow } from "./types";

// A stored attempt is always a submitted one (also auto-submitted or waiting for the
// teacher's check), and a student has at most one per test, whatever the link.
export type SubmittedAttempt = { id: string; link_id: string; student_id: string; student_name: string; student_email?: string | null };
type SharedLink = { id: string; class_id: string | null; is_active: boolean };

export const clean = (email: string) => email.trim().toLowerCase();
// The API leaves the email out when it already stands in for a missing name.
export const emailOf = (attempt: Pick<SubmittedAttempt, "student_name" | "student_email">) => clean(attempt.student_email ?? attempt.student_name);

/** All attempts, from those loaded before and the current first page of the journal; null when they do not add up to the count. */
export function completeAttempts<T extends { id: string }>(known: T[], page: T[], count: number): T[] | null {
  if (page.length === count) return page;
  const older = known.filter((attempt) => !page.some((shown) => shown.id === attempt.id));
  // With nothing known on the page, newer attempts may lie beyond it.
  return older.length < known.length && page.length + older.length === count ? [...page, ...older] : null;
}

// By email too: a student who came by an open link is not tied to the roster row yet.
const isBy = (member: ClassRow["web_class_members"][number], attempt: SubmittedAttempt) => member.student_id === attempt.student_id || clean(member.email) === emailOf(attempt);

export const missingMembers = (row: ClassRow, attempts: SubmittedAttempt[]) =>
  row.web_class_members.filter((member) => !attempts.some((attempt) => isBy(member, attempt)));

export function notSubmitted(links: SharedLink[], classes: ClassRow[], attempts: SubmittedAttempt[]) {
  // A closed link nobody used was most likely made by mistake: do not list that class.
  const shown = classes.filter((row) => row.is_active && links.some((link) => link.class_id === row.id && (link.is_active || attempts.some((attempt) => attempt.link_id === link.id))));
  return {
    classes: shown.map((row) => {
      const members = row.web_class_members.map((member) => ({ ...member, label: member.name?.trim() || member.email }));
      return {
        id: row.id, name: row.name, total: members.length,
        missing: members.filter((member) => !attempts.some((attempt) => isBy(member, attempt)))
          // Namesakes are told apart by email, so nobody is blamed for the other one.
          .map((member) => members.some((other) => other !== member && other.label.toLowerCase() === member.label.toLowerCase()) ? `${member.label} (${member.email})` : member.label)
          .sort((a, b) => a.localeCompare(b)),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    // Accounts on none of these lists: the loaded lists are out of date, or a listed student used another email.
    outside: attempts.filter((attempt) => !shown.some((row) => row.web_class_members.some((member) => isBy(member, attempt)))).map((attempt) => attempt.student_id).sort(),
  };
}
