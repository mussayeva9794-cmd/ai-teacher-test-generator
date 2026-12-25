// A stored attempt is always a submitted one (also auto-submitted or waiting for the
// teacher's check), and a student has at most one per test, whatever the link.
export type SubmittedAttempt = { id: string; link_id: string; student_id: string; student_name: string; student_email?: string | null };
type SharedLink = { id: string; class_id: string | null; is_active: boolean };
type RosterClass = { id: string; name: string; is_active: boolean; web_class_members: { id: string; email: string; student_id: string | null; name?: string | null }[] };
export type ClassNotSubmitted = { id: string; name: string; total: number; missing: { id: string; label: string }[] };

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
  const ids = new Set(attempts.map((attempt) => attempt.student_id));
  const emails = new Set(attempts.map(emailOf));
  const linkClass = new Map(links.map((link) => [link.id, link.class_id]));
  const usedClasses = new Set(attempts.map((attempt) => linkClass.get(attempt.link_id)));
  // A closed link nobody used was most likely made by mistake: do not list that class.
  const shared = new Set(links.filter((link) => link.is_active || usedClasses.has(link.class_id)).map((link) => link.class_id));
  const shown = classes.filter((row) => row.is_active && shared.has(row.id) && row.web_class_members.length);
  const rows: ClassNotSubmitted[] = shown.map((row) => {
    const members = row.web_class_members.map((member) => ({ ...member, label: member.name?.trim() || member.email }));
    const same = (label: string) => members.filter((member) => member.label.toLowerCase() === label.toLowerCase()).length;
    return {
      id: row.id, name: row.name, total: members.length,
      // By email too: a student who came by an open link is not tied to the roster row yet.
      missing: members.filter((member) => !(member.student_id && ids.has(member.student_id)) && !emails.has(clean(member.email)))
        // Namesakes are told apart by email, so nobody is blamed for the other one.
        .map((member) => ({ id: member.id, label: same(member.label) > 1 ? `${member.label} (${member.email})` : member.label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const members = shown.flatMap((row) => row.web_class_members);
  const memberIds = new Set(members.map((member) => member.student_id));
  const memberEmails = new Set(members.map((member) => clean(member.email)));
  return {
    classes: rows,
    // Submitted from accounts on none of these lists: possibly a listed student with another email.
    outside: attempts.filter((attempt) => !memberIds.has(attempt.student_id) && !memberEmails.has(emailOf(attempt))).length,
    // A class link ties the account to the class roster; if the loaded roster does not have it, it is out of date.
    unknown: attempts.filter((attempt) => {
      const row = shown.find((item) => item.id === linkClass.get(attempt.link_id));
      return row && !row.web_class_members.some((member) => member.student_id === attempt.student_id || clean(member.email) === emailOf(attempt));
    }).map((attempt) => attempt.student_id).sort().join(),
  };
}
