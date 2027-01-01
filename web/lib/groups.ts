// Splits the students who are in class into groups for work in the lesson.
// Nothing here is random: the order of the students is shuffled beforehand, so the same order and settings give the same groups.

/** What the teacher sets: how many groups there are, or how many students work together. */
export type SplitBy = "count" | "size";

/** With fewer students there is nothing to split without leaving somebody alone. */
export const MIN_PRESENT = 4;

/** The largest number worth offering: nobody works alone, and there are always two groups or more. */
export const splitLimit = (present: number, by: SplitBy) => by === "count" ? Math.floor(present / 2) : Math.ceil(present / 2);

/** The chosen number as far as it suits those present: the choice itself is kept for when more students come. */
export const fittingValue = (present: number, by: SplitBy, value: number) => Math.max(2, Math.min(value, splitLimit(present, by)));

function groupCount(present: number, by: SplitBy, value: number) {
  const fitting = fittingValue(present, by, value);
  // Groups of 4 from 11 students are 3, 4 and 4; pairs from 7 are 2, 2 and 3, as nobody is left alone.
  return by === "count" ? fitting : fittingValue(present, "count", Math.round(present / fitting));
}

/** Cuts the order into groups whose sizes differ by one student at most; no groups when too few are present. */
export function splitIntoGroups<T>(order: T[], by: SplitBy, value: number): T[][] {
  if (order.length < MIN_PRESENT) return [];
  const count = groupCount(order.length, by, value);
  const start = (group: number) => Math.floor(group * order.length / count);
  return Array.from({ length: count }, (_, i) => order.slice(start(i), start(i + 1)));
}

/** Follows the class list: removed students leave the order, new ones join its end, and nobody else moves. */
export const syncOrder = (order: string[], ids: string[]) => [...order.filter(id => ids.includes(id)), ...ids.filter(id => !order.includes(id))];

/** The groups as a message: one line for each. */
export const groupsText = (className: string, groups: string[][], title: (n: number) => string) =>
  [className, ...groups.map((names, i) => `${title(i + 1)}: ${names.join(", ")}`)].join("\n");
