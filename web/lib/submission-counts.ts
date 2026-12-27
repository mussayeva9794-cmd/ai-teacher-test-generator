// Submitted works per test for the teacher's library. Pure: the caller reads the rows.
export type SubmissionCount = { submitted: number; to_check: number };
export type AttemptMark = { id: string; test_id: string; percentage: number | null };
/** Up to PAGE_SIZE rows of these tests in id order, after the given id; null when they could not be read. */
export type ReadMarks = (testIds: string[], after: string | null) => Promise<AttemptMark[] | null>;

export const IDS_PER_REQUEST = 100;
export const PAGE_SIZE = 1000; // PostgREST silently cuts a longer answer

/** Counts for every id; null when any part is missing, so that a partial count is never shown as the real one. */
export async function countSubmissions(testIds: readonly string[], read: ReadMarks): Promise<Map<string, SubmissionCount> | null> {
  const counts = new Map(testIds.map(id => [id, { submitted: 0, to_check: 0 }]));
  const chunks = Array.from({ length: Math.ceil(testIds.length / IDS_PER_REQUEST) },
    (_, index) => testIds.slice(index * IDS_PER_REQUEST, (index + 1) * IDS_PER_REQUEST));
  const complete = await Promise.all(chunks.map(async ids => {
    let after: string | null = null;
    while (true) {
      const rows: AttemptMark[] | null = await read(ids, after).catch(() => null);
      if (!rows) return false;
      for (const row of rows) {
        const count = counts.get(row.test_id);
        if (!count) continue;
        count.submitted += 1;
        // The score stays empty until the teacher gives it, as in web_test_attempt_summary.
        if (row.percentage === null) count.to_check += 1;
      }
      if (rows.length < PAGE_SIZE) return true;
      after = rows[rows.length - 1].id;
    }
  }));
  return complete.every(Boolean) ? counts : null;
}
