// Splits the students who are in class into groups for work in the lesson.
// Only the order of the students is random: the same order, absences and settings always give the same groups.

import { shuffled, type Random } from "./student-picker";

/** What the teacher sets: how many groups there are, or how many students work together. */
export type SplitBy = "count" | "size";

/** With fewer students there is nothing to split without leaving somebody alone. */
export const MIN_PRESENT = 4;

function groupCount(present: number, by: SplitBy, value: number) {
  // Groups of 4 from 11 students are 3, 4 and 4; pairs from 7 are 2, 2 and 3, as nobody is left alone.
  return Math.max(2, Math.min(by === "count" ? value : Math.round(present / value), Math.floor(present / 2)));
}

/** The number the groups really have: the chosen one may not suit those present, but it is kept for when more come. */
export function shownValue(present: number, by: SplitBy, value: number) {
  const count = groupCount(present, by, value);
  return by === "count" ? count : Math.max(Math.floor(present / count), Math.min(value, Math.ceil(present / count)));
}

/** The numbers worth offering: each one gives exactly that many groups, or at least one group of that size. */
export const splitOptions = (present: number, by: SplitBy) =>
  Array.from({ length: Math.max(0, Math.ceil(present / 2) - 1) }, (_, i) => i + 2).filter(value => shownValue(present, by, value) === value);

const bySize = (groups: string[][]) => [...groups].sort((a, b) => a.length - b.length);

/**
 * Cuts the whole class into groups, then takes the absent ones out of theirs. The others are already seated,
 * so only as many of them move as it takes to keep the sizes within one student of each other.
 * No groups when too few are present.
 */
export function splitIntoGroups(order: string[], absent: string[], by: SplitBy, value: number): string[][] {
  const present = order.filter(id => !absent.includes(id)).length;
  if (present < MIN_PRESENT) return [];
  const full = groupCount(order.length, by, value), count = groupCount(present, by, value);
  const start = (group: number) => Math.floor(group * order.length / full);
  const groups = Array.from({ length: full }, (_, i) => order.slice(start(i), start(i + 1)).filter(id => !absent.includes(id)));
  const moving: string[] = [];
  while (groups.length > count) {
    const smallest = groups.indexOf(bySize(groups)[0]);
    moving.push(...groups[smallest]);
    // The last group takes the free number, so that the others keep theirs.
    const last = groups.pop()!;
    if (smallest < groups.length) groups[smallest] = last;
  }
  for (const id of moving) bySize(groups)[0].push(id);
  for (;;) {
    const sorted = bySize(groups), smallest = sorted[0], largest = sorted[count - 1];
    if (largest.length - smallest.length <= 1) return groups;
    smallest.push(largest.pop()!);
  }
}

const membership = (groups: string[][]) => groups.map(group => [...group].sort().join()).sort().join(";");

/** A new order in which somebody works with somebody else: in a small class chance alone may repeat the groups. */
export function reshuffled(order: string[], split: (order: string[]) => string[][], random?: Random): string[] {
  const before = membership(split(order));
  let next = shuffled(order, random);
  for (let tries = 1; tries < 30 && membership(split(next)) === before; tries++) next = shuffled(order, random);
  return next;
}

/** Follows the class list: removed students leave the order, new ones join its end, and nobody else moves. */
export const syncOrder = (order: string[], ids: string[]) => [...order.filter(id => ids.includes(id)), ...ids.filter(id => !order.includes(id))];

/** The groups as a message: one line for each. */
export const groupsText = (className: string, groups: string[][], title: (n: number) => string) =>
  [className, ...groups.map((names, i) => `${title(i + 1)}: ${names.join(", ")}`)].join("\n");
