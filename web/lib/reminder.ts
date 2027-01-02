// A polite reminder for the class chat about a test that some students have not submitted yet.
import { testLocale } from "./i18n/config";
import { dictionaries } from "./i18n/dictionaries/index";
import { formatDate } from "./i18n/format";
import { linkState } from "./link-state";
import type { MessageLink } from "./share-message";
import type { ClassRow, ShareSettings, TestRow } from "./types";

type Link = MessageLink & { id: string; variant_name: string; is_active: boolean; created_at: string; outdated?: number | null };
type Member = ClassRow["web_class_members"][number];

/**
 * The link students of a class can use now: one with the current version of the test first, then the newest.
 * Links without a class, also those for a list of emails, never count: they may not let the whole class in.
 * Without such a link, "closed" means that opening one again is enough; "expired", that a new one is needed.
 */
export function reminderLink<L extends Link>(links: L[], classId: string, now = Date.now()): { link: L; open: number } | "closed" | "expired" {
  const own = links.filter((link) => link.class_id === classId);
  const open = own.filter((link) => linkState(link, now) === "open");
  const old = (link: L) => Number(typeof link.outdated === "number");
  const [link] = [...open].sort((a, b) => old(a) - old(b) || Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? -1 : 1));
  if (link) return { link, open: open.length };
  return own.some((item) => linkState({ ...item, is_active: true }, now) === "open") ? "closed" : "expired";
}

/** A name on one line that WhatsApp does not turn into bold text, a quote or a list; empty when there is only an email. */
function chatName({ name }: Member): string {
  const plain = (name ?? "").replace(/\p{Cf}/gu, "").replace(/[\p{C}\s*_~`]+/gu, " ").replace(/^[\s>•–—-]+/, "").trim();
  return plain.includes("@") ? "" : plain;
}

/** Each name once; `unnamed`: how many students have none; `shared`: names that somebody else in the class has too. */
export function reminderNames(missing: Member[], roster: Member[]) {
  const same = (name: string) => (member: Member) => chatName(member).toLowerCase() === name.toLowerCase();
  const all = missing.map(chatName).filter(Boolean);
  const names = all.filter((name, i) => all.findIndex((other) => other.toLowerCase() === name.toLowerCase()) === i).sort((a, b) => a.localeCompare(b));
  return { names, unnamed: missing.length - all.length, shared: names.filter((name) => roster.filter(same(name)).length > 1) };
}

/**
 * Students read it, so it is in the language of the test, like the message with the link.
 * `missing`: how many students it is for; there are fewer names when some are shared or not known.
 */
export function reminderText(test: Pick<TestRow, "title" | "language">, link: Pick<MessageLink, "url"> & { settings: Pick<ShareSettings, "deadline_at"> }, names: string[], missing = names.length): string {
  const locale = testLocale(test.language);
  const { reminder: r, shareMessage: m } = dictionaries[locale];
  const title = test.title.replace(/\s+/g, " ").trim(), deadline = link.settings?.deadline_at;
  return [
    [title ? r.about(title) : r.untitled, deadline && m.deadline(formatDate(locale, deadline, "dayTimeLong")), link.url],
    names.length ? [r.waiting(missing), ...names] : [],
    [m.classAccess, r.help],
  ].map((part) => part.filter(Boolean).join("\n")).filter(Boolean).join("\n\n");
}

/** For the whole class, without names: some may have submitted already, so it says that they need not worry. */
export const classReminder = (test: Pick<TestRow, "title" | "language">, link: Parameters<typeof reminderText>[1]) =>
  `${reminderText(test, link, [])}\n${dictionaries[testLocale(test.language)].reminder.done}`;
