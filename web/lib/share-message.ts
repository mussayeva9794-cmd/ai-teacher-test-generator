// A ready message for the class chat. Students read it, so it is written in the
// language of the test; the teacher can edit it before sending.
import { testLocale } from "./i18n/config";
import { dictionaries } from "./i18n/dictionaries/index";
import { formatDate } from "./i18n/format";
import type { ShareSettings, TestRow } from "./types";

export type MessageLink = { url: string; class_id: string | null; settings: ShareSettings };

export function shareMessage(test: Pick<TestRow, "title" | "language">, link: MessageLink): string {
  const locale = testLocale(test.language);
  const m = dictionaries[locale].shareMessage;
  const { deadline_at, timer_minutes, allowed_students, strict_mode, leave_limit, question_seconds } = link.settings;
  const title = test.title.replace(/\s+/g, " ").trim();
  // The same rules as in shareContext: a class needs Google, a list any verified email.
  const access = link.class_id ? m.classAccess : allowed_students?.length ? m.emailAccess : m.openAccess;
  // The work is submitted once there are more leaves than allowed.
  const strict = leave_limit === null ? m.strict : m.strictLimit((leave_limit ?? 2) + 1);
  return [
    title ? m.test(title) : m.untitled,
    link.url,
    deadline_at && m.deadline(formatDate(locale, deadline_at, "dayTimeLong")),
    timer_minutes > 0 && m.timer(timer_minutes),
    // Only strict mode limits each question, and it never reopens a previous one, with or without that limit.
    strict_mode && question_seconds > 0 && m.questionLimit(question_seconds),
    strict_mode && m.noReturn,
    access,
    strict_mode && strict,
  ].filter(Boolean).join("\n");
}

/** Longer addresses may be refused on the way to WhatsApp: servers often stop at 8 KB, and a Cyrillic letter takes 6 characters. */
export const WHATSAPP_URL_LIMIT = 6000;

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
