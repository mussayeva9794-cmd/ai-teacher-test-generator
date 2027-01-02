// "Now running" above the teacher's library: the links students can use now and how many have submitted.
import { linkState } from "./link-state";
import { liveCount, type LiveCount } from "./live-count";
import type { ClassRow, ShareSettings } from "./types";

export type StoredLink = {
  id: string; token: string; test_id: string; class_id: string | null; variant_name: string;
  settings: ShareSettings; is_active: boolean; created_at: string; web_tests: { title: string; language: string };
};
export type SubmittedMark = { id: string; test_id: string; link_id: string; student_id: string };
/** `class_name` is null without a class; then `listed` tells a list of emails from a link for anyone. */
export type OpenLink = LiveCount & {
  id: string; test_id: string; title: string; language: string; class_id: string | null; class_name: string | null; listed: boolean;
  variant_name: string; deadline_at: string | null; created_at: string; url: string;
};

/** Rows shown before "show all". */
export const SHOWN_LINKS = 4;
/** On a phone; the same number is in features.css. */
export const SHOWN_ON_PHONE = 2;
/** The most links counted in one request. The order below leaves out the oldest forgotten ones first. */
export const MAX_OPEN_LINKS = 50;
const DAY = 86_400_000;
// Teachers rarely close a link without a deadline. After two weeks it is most likely forgotten,
// so it goes last and is seen only under "show all".
const STALE_AFTER = 14 * DAY;

export const isStale = (link: { deadline_at: string | null; created_at: string }, now = Date.now()) =>
  !link.deadline_at && now - Date.parse(link.created_at) > STALE_AFTER;

/**
 * Links students can really use: the soonest deadline first, then those without one, the newest first.
 * A class that got the same variant again with the same deadline, for example after an edit, is listed once, with the
 * newer link: the reminder must not lead to the old one. With another deadline both stay: one may be for an absent student.
 */
export function openNow(links: StoredLink[], classes: ClassRow[], now = Date.now()): StoredLink[] {
  const closesAt = ({ settings }: StoredLink) => settings.deadline_at ? Date.parse(settings.deadline_at) : Number.MAX_SAFE_INTEGER;
  const open = links
    // A link of an archived class lets nobody in.
    .filter(link => linkState(link, now) === "open" && (!link.class_id || classes.some(row => row.id === link.class_id && row.is_active)));
  return open
    .filter(link => !open.some(other => link.class_id && other.class_id === link.class_id && other.test_id === link.test_id && other.variant_name === link.variant_name
      && Date.parse(other.created_at) > Date.parse(link.created_at) && closesAt(other) === closesAt(link)))
    .sort((a, b) => closesAt(a) - closesAt(b) || Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, MAX_OPEN_LINKS);
}

/**
 * A class is counted by the whole test, since a student has one attempt whatever the link; other links by themselves.
 * The results page also finds the emails of accounts on no class list. Here they are not read, so a student who came by
 * a link for anyone and never opened one for a class is not counted for the class yet.
 */
export function countLink(link: StoredLink, classes: ClassRow[], marks: SubmittedMark[]): LiveCount {
  const students = marks.filter(mark => mark.test_id === link.test_id && (link.class_id || mark.link_id === link.id)).map(mark => mark.student_id);
  const members = classes.find(row => row.id === link.class_id)?.web_class_members;
  return liveCount(students, members, classes.flatMap(row => row.web_class_members), link.settings.allowed_students);
}

/** Calendar days from today to the deadline in the time zone of the browser; 0 is today. */
export function daysUntil(deadline: string, now = Date.now()): number {
  return Math.round((new Date(deadline).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
}
