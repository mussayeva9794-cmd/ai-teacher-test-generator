// One test for several classes: a link of its own for each, with the same settings.
import { linkState } from "./link-state";
import type { MessageLink } from "./share-message";
import type { ClassRow, ShareSettings } from "./types";

type Link = MessageLink & { variant_name: string; is_active: boolean; outdated?: number | null };
type ReadyLink = { name: string; url: string; settings: ShareSettings };
type Wanted = { variant_name: string; settings: ShareSettings };

const hasStudents = (row: ClassRow) => row.is_active && row.web_class_members.length > 0;

/** The other classes offered once one is chosen; none when no other class could take the test. */
export function otherClasses(classes: ClassRow[], mainId: string): ClassRow[] {
  if (!classes.some(row => row.id === mainId && hasStudents(row))) return [];
  const others = classes.filter(row => row.is_active && row.id !== mainId);
  return others.some(hasStudents) ? others : [];
}

/** The classes that get links, in the order of the teacher's list; fewer than two is the ordinary form. */
export function chosenClasses(classes: ClassRow[], mainId: string, moreIds: string[]): ClassRow[] {
  const others = otherClasses(classes, mainId).filter(row => moreIds.includes(row.id) && hasStudents(row));
  return others.length ? classes.filter(row => row.id === mainId || others.includes(row)) : [];
}

/** Open links of a class that give students the current test. */
const currentLinks = (links: Link[], classId: string) => links.filter(link => link.class_id === classId && linkState(link) === "open" && (link.outdated ?? null) === null);

const within = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(value) || 0));

/** What the server stores of the form for a class: it corrects some values and does not use the list of emails. */
function storedSettings(form: ShareSettings): ShareSettings {
  return {
    ...form, allowed_students: [], deadline_at: form.deadline_at || null, timer_minutes: within(form.timer_minutes, 0, 240),
    one_question_at_a_time: form.one_question_at_a_time || form.strict_mode, require_fullscreen: form.strict_mode && form.require_fullscreen,
    question_seconds: form.question_seconds >= 1 ? within(form.question_seconds, 15, 600) : 0,
  };
}

/**
 * Whether a link for a class with these settings of the form would be stored with the given ones.
 * Anything unknown or unexpected counts as different: that only means one more link, with a warning.
 */
export function sameSettings(form: ShareSettings, stored: Partial<ShareSettings> | null): boolean {
  const expected: Record<string, unknown> = storedSettings(form);
  // What the server takes for a field that an older link does not have.
  const actual: Record<string, unknown> = {
    allowed_students: [], deadline_at: null, timer_minutes: 0, one_question_at_a_time: stored?.strict_mode === true, randomize: true,
    reveal_score: false, reveal_answers: false, strict_mode: false, leave_limit: 2, question_seconds: 0, require_fullscreen: false, ...stored,
  };
  return Object.keys({ ...expected, ...actual }).every(key => JSON.stringify(expected[key]) === JSON.stringify(actual[key]));
}

/** The open, up-to-date link of a class with this variant and these settings, if there is one. */
function sameLink(links: Link[], classId: string, { variant_name, settings }: Wanted): Link | undefined {
  return currentLinks(links, classId).find(link => link.variant_name === variant_name && sameSettings(settings, link.settings));
}

/** Who has the wanted link and who does not. `made`: addresses just received, in case the list could not be loaded after that. */
export function splitClasses(chosen: ClassRow[], links: Link[], wanted: Wanted, made: Record<string, string> = {}) {
  const ready: ReadyLink[] = [], missing: string[] = [], other: string[] = [];
  for (const { id, name } of chosen) {
    const listed = links.some(link => link.url === made[id]);
    const link = sameLink(links, id, wanted), url = link?.url ?? (listed ? undefined : made[id]);
    if (url) ready.push({ name, url, settings: link?.settings ?? storedSettings(wanted.settings) });
    else missing.push(name);
    if (!url && currentLinks(links, id).length) other.push(name);
  }
  return { ready, missing, other };
}

/**
 * Creates the links that are missing, one after another; a class that fails does not stop the rest.
 * What exists is asked of the server first, so a repeated press or a lost answer never makes a second link.
 */
export async function linkClasses<L extends Link>(chosen: ClassRow[], wanted: Wanted, list: () => Promise<L[]>, create: (classId: string) => Promise<string>) {
  let links = await list();
  const made: Record<string, string> = {};
  let failure: unknown;
  for (const { id } of chosen) {
    if (sameLink(links, id, wanted)) continue;
    try { made[id] = await create(id); } catch (cause) { failure ??= cause; }
  }
  links = await list().catch(() => links);
  return { links, made, failure };
}

/** All links as one for the ready message: its address becomes the lines «7А: address». The rules are those the links have. */
export const linksForMessage = (ready: ReadyLink[]): MessageLink =>
  ({ url: ready.map(({ name, url }) => `${name}: ${url}`).join("\n"), class_id: "several", settings: ready[0].settings });
