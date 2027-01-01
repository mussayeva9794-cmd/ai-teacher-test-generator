import { markList, type MarkGroup, type MarkWork } from "./mark-list";

// Certificates for the best results of a test. Only stored results are used: a work waiting for the teacher has none yet.
/** label: for the teacher, with the email of a namesake. name: for the certificate; empty when unknown, to be written by hand. */
export type Ranked = { key: string; label: string; name: string; percentage: number; place: number };
export const PLACES = 3;

/** Every student with a checked work, best results first. Equal results share a place, and the next result takes the next place. */
export function ranking(works: MarkWork[], groups: MarkGroup[], chosen: MarkGroup | undefined, noName: string): { ranked: Ranked[]; waiting: number } {
  const best = new Map<string, MarkWork>();
  for (const work of works) {
    const other = best.get(work.student_id);
    if (!other || (work.percentage ?? -1) > (other.percentage ?? -1)) best.set(work.student_id, work);
  }
  const rows = markList([...best.values()], groups, chosen, {}, noName);
  const ranked = rows.flatMap(({ key, name: label, percentage }) => {
    if (percentage === null) return [];
    const name = best.get(key)!.student_name?.replace(/\s+/g, " ").trim() ?? "";
    // For an account without a name the API gives its email, or "Student", which is no name for a certificate.
    return [{ key, label, name: name.includes("@") || name === "Student" ? "" : name, percentage: Math.round(percentage * 100) / 100 }];
  });
  const results = [...new Set(ranked.map((row) => row.percentage))].sort((a, b) => b - a);
  return {
    ranked: ranked.map((row) => ({ ...row, place: results.indexOf(row.percentage) + 1 })).sort((a, b) => a.place - b.place),
    waiting: rows.filter((row) => row.state === "waiting").length,
  };
}

/** Whether a student gets a certificate by the rule: a place among the first, or at least so many percent. Never for zero. */
export const deserves = ({ percentage, place }: Ranked, least: number | null) =>
  percentage > 0 && (least === null ? place <= PLACES : least >= 1 && least <= 100 && percentage >= least);

/** Font size that keeps a long text, or a long word, within the space for `chars` characters with `line` to a line. */
export function fitted(text: string, size: number, chars: number, line: number): number {
  const word = Math.max(1, ...text.split(/\s+/).map((part) => part.length));
  return Math.round(size * Math.min(1, Math.sqrt(chars / Math.max(1, text.length)), Math.max(0.5, line / word)) * 100) / 100;
}
