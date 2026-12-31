// Whom to ask next in the lesson: everyone present once in random order, then a new round.
// A round holds member ids only: it is kept in this tab, and names or emails have no place there.

export type Round = {
  // "Not in class" is said about one day, so a round does not outlive it.
  day: string;
  queue: string[];
  // Null only when nobody is left in the queue.
  current: string | null;
  called: string[];
  absent: string[];
};

/** A whole number from 0 up to, but not including, `below`. */
export type Random = (below: number) => number;

const cryptoRandom: Random = below => {
  // The uneven end of the range is thrown away, or the first students would come up slightly more often.
  const limit = 2 ** 32 - 2 ** 32 % below;
  let value: number;
  do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= limit);
  return value % below;
};

/** Fisher-Yates: every order is equally likely. */
export function shuffled(ids: string[], random: Random = cryptoRandom): string[] {
  const result = [...ids];
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const today = () => new Date().toDateString();
const withNext = (round: Round): Round => round.current || !round.queue.length ? round : { ...round, current: round.queue[0], queue: round.queue.slice(1) };

function inserted(queue: string[], id: string, random: Random): string[] {
  const at = random(queue.length + 1);
  return [...queue.slice(0, at), id, ...queue.slice(at)];
}

export const startRound = (ids: string[], random: Random = cryptoRandom): Round =>
  withNext({ day: today(), queue: shuffled(ids, random), current: null, called: [], absent: [] });

/** The current student has answered; after the last one nobody is current. */
export const callNext = (round: Round): Round =>
  round.current ? withNext({ ...round, called: [...round.called, round.current], current: null }) : round;

/** The current student is not in class: out of the round, and another one is called. */
export const markAbsent = (round: Round): Round =>
  round.current ? withNext({ ...round, absent: [...round.absent, round.current], current: null }) : round;

/** A student who came after all takes a random place among those still to be called. */
export const bringBack = (round: Round, id: string, random: Random = cryptoRandom): Round =>
  round.absent.includes(id) ? withNext({ ...round, absent: round.absent.filter(other => other !== id), queue: inserted(round.queue, id, random) }) : round;

/** Everyone who answered, once more; whoever answered last does not start. */
export function nextRound(round: Round, random: Random = cryptoRandom): Round {
  const queue = shuffled(round.called, random);
  if (queue.length > 1 && queue[0] === round.called.at(-1)) {
    const other = 1 + random(queue.length - 1);
    [queue[0], queue[other]] = [queue[other], queue[0]];
  }
  return withNext({ ...round, queue, called: [] });
}

/** Follows the class list: removed students leave the round, new ones join those still to be called. */
export function syncRound(round: Round, ids: string[], random: Random = cryptoRandom): Round {
  const known = [...round.queue, ...round.called, ...round.absent, ...round.current ? [round.current] : []];
  const added = ids.filter(id => !known.includes(id));
  if (!added.length && known.every(id => ids.includes(id))) return round;
  const listed = (id: string) => ids.includes(id);
  return withNext({
    ...round,
    queue: added.reduce((queue, id) => inserted(queue, id, random), round.queue.filter(listed)),
    current: round.current && listed(round.current) ? round.current : null,
    called: round.called.filter(listed),
    absent: round.absent.filter(listed),
  });
}

/** Goes on with today's round, or starts one. */
export const resumeRound = (kept: Round | null, ids: string[], random: Random = cryptoRandom): Round =>
  kept?.day === today() ? syncRound(kept, ids, random) : startRound(ids, random);

const storageKey = (classId: string) => `mugalim_picker_${classId}`;

export function saveRound(classId: string, round: Round) {
  try { window.sessionStorage.setItem(storageKey(classId), JSON.stringify(round)); } catch { /* full or blocked: the round lives until the page is left */ }
}

export function readRound(classId: string): Round | null {
  try {
    const { day, queue, current, called, absent } = JSON.parse(window.sessionStorage.getItem(storageKey(classId)) || "null");
    const ids = [...queue, ...called, ...absent, ...current === null ? [] : [current]];
    const valid = [queue, called, absent].every(Array.isArray) && ids.every(id => typeof id === "string") && new Set(ids).size === ids.length
      && (current !== null || !queue.length);
    return valid ? { day, queue, current, called, absent } : null;
  } catch { return null; }
}

/**
 * What the class sees instead of an email: the name, or the student's number in the class list.
 * Namesakes carry the number too. `numbered` is for the teacher's own list, where the number is explained.
 */
export function pickerStudents(members: { id: string; name?: string | null }[], numberOnly: (n: number) => string) {
  const names = members.map(({ name }) => name && !name.includes("@") && /\p{L}/u.test(name) ? name.trim().replace(/\s+/g, " ") : null);
  return members.map(({ id }, index) => {
    const name = names[index];
    const twin = names.some((other, at) => at !== index && name && other?.toLowerCase() === name.toLowerCase());
    return { id, label: !name ? numberOnly(index + 1) : twin ? `${name} (№\u00a0${index + 1})` : name, numbered: !name || twin };
  });
}
