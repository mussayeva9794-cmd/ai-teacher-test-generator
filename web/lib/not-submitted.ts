// A stored attempt is always a submitted one (also auto-submitted or waiting for the
// teacher's check), and a student has at most one per test, whatever the link.
export type SubmittedAttempt = { id: string; link_id: string; student_id: string; student_name: string; student_email?: string | null };
type SharedLink = { id: string; class_id: string | null; is_active: boolean };
type RosterClass = { id: string; name: string; is_active: boolean; web_class_members: { id: string; email: string; student_id: string | null; name?: string | null }[] };

const clean = (email: string) => email.trim().toLowerCase();
// The API leaves the email out when it already stands in for a missing name.
const emailOf = (attempt: SubmittedAttempt) => clean(attempt.student_email ?? attempt.student_name);

/** All attempts, from those already known and the first page of the journal; null when some must be loaded again. */
export function completeAttempts<T extends { id: string }>(known: T[], page: T[], count: number): T[] | null {
  if (page.length === count) return page;
  const ids = new Set(known.map((attempt) => attempt.id));
  const added = page.filter((attempt) => !ids.has(attempt.id));
  // With nothing known on the page, newer attempts may lie beyond it.
  return added.length < page.length && known.length + added.length === count ? [...known, ...added] : null;
}

export function notSubmitted(links: SharedLink[], classes: RosterClass[], attempts: SubmittedAttempt[]) {
  // By email too: a student who came by an open link is not tied to the roster row yet.
  const isBy = (member: RosterClass["web_class_members"][number], attempt: SubmittedAttempt) =>
    member.student_id === attempt.student_id || clean(member.email) === emailOf(attempt);
  const has = (row: RosterClass, attempt: SubmittedAttempt) => row.web_class_members.some((member) => isBy(member, attempt));
  const cameBy = (row: RosterClass, attempt: SubmittedAttempt) => links.some((link) => link.class_id === row.id && link.id === attempt.link_id);
  // A closed link nobody used was most likely made by mistake: do not list that class.
  const isShared = (row: RosterClass) => links.some((link) => link.class_id === row.id && link.is_active) || attempts.some((attempt) => cameBy(row, attempt));
  const shown = classes.filter((row) => row.is_active && row.web_class_members.length && isShared(row));
  return {
    classes: shown.map((row) => {
      const members = row.web_class_members.map((member) => ({ ...member, label: member.name?.trim() || member.email }));
      const same = (label: string) => members.filter((member) => member.label.toLowerCase() === label.toLowerCase()).length;
      return {
        id: row.id, name: row.name, total: members.length,
        missing: members.filter((member) => !attempts.some((attempt) => isBy(member, attempt)))
          // Namesakes are told apart by email, so nobody is blamed for the other one.
          .map((member) => same(member.label) > 1 ? `${member.label} (${member.email})` : member.label)
          .sort((a, b) => a.localeCompare(b)),
      };
    }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    // From accounts on none of these lists: possibly a listed student with another email.
    outside: attempts.filter((attempt) => !shown.some((row) => has(row, attempt))).length,
    // A class link ties the account to the class roster; if the loaded roster does not have it, it is out of date.
    unknown: attempts.filter((attempt) => shown.some((row) => cameBy(row, attempt) && !has(row, attempt))).map((attempt) => attempt.student_id).sort().join(),
  };
}
