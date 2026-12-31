// A class's results across the teacher's tests: one row per student, one
// column per test the class has taken, oldest first.

import { studentIdentity } from "./student-names";

export type ProgressAttempt = { test_id: string; student_id: string; percentage: number | null; submitted_at: string };
export type ProgressTest = { id: string; title: string };
export type ProgressMember = { email: string; student_id: string | null; full_name?: string | null };

export type ProgressRow = {
  // The roster name the teacher typed, else the profile name once the
  // student has signed in; null when there is neither.
  name: string | null;
  email: string;
  // null: not taken; "pending": waiting for the teacher's check.
  cells: (number | "pending" | null)[];
  average: number | null;
  // Last graded score minus the first one, when there are at least two.
  trend: number | null;
};

// date: when the class first handed the test in.
export type ProgressColumn = ProgressTest & { date: string };
export type ProgressData = { columns: ProgressColumn[]; rows: ProgressRow[]; truncated?: boolean };

export function classProgress(members: ProgressMember[], tests: ProgressTest[], attempts: ProgressAttempt[], names: Map<string, string> = new Map()) {
  const studentIds = new Set(members.flatMap((member) => member.student_id ? [member.student_id] : []));
  const mine = attempts.filter((attempt) => studentIds.has(attempt.student_id));
  // Tests in the order the class first wrote them; untaken tests are left out.
  const firstTaken = new Map<string, string>();
  for (const attempt of mine) {
    const first = firstTaken.get(attempt.test_id);
    if (first === undefined || Date.parse(attempt.submitted_at) < Date.parse(first)) firstTaken.set(attempt.test_id, attempt.submitted_at);
  }
  const columns: ProgressColumn[] = tests.filter((test) => firstTaken.has(test.id))
    .map((test) => ({ ...test, date: firstTaken.get(test.id)! })).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const byStudentTest = new Map(mine.map((attempt) => [`${attempt.student_id}:${attempt.test_id}`, attempt]));
  const rows: ProgressRow[] = members.map((member) => {
    const cells = columns.map((test) => {
      const attempt = member.student_id ? byStudentTest.get(`${member.student_id}:${test.id}`) : undefined;
      return !attempt ? null : attempt.percentage === null ? "pending" as const : attempt.percentage;
    });
    const graded = cells.filter((cell): cell is number => typeof cell === "number");
    const shown = studentIdentity(member.student_id ? names.get(member.student_id) : null, member.email, member.full_name);
    return {
      name: shown.email ? shown.name : null, email: member.email, cells,
      average: graded.length ? Math.round(graded.reduce((sum, value) => sum + value, 0) / graded.length) : null,
      trend: graded.length >= 2 ? Math.round(graded[graded.length - 1] - graded[0]) : null,
    };
  }).sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email) || a.email.localeCompare(b.email));
  return { columns, rows };
}
