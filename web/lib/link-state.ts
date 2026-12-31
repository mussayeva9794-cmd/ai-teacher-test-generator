import { canStartAttempt } from "./attempt-window";

type Link = { is_active: boolean; settings?: { deadline_at?: string | null } | null };

/** What a student who opens the link now would meet. */
export function linkState({ is_active, settings }: Link, now = Date.now()): "open" | "closed" | "expired" {
  if (!is_active) return "closed";
  return canStartAttempt(settings?.deadline_at ?? null, now) ? "open" : "expired";
}

/** A moment as the value of a datetime-local field, in the time zone of the browser. */
export const localInputValue = (time: number) =>
  new Date(time - new Date(time).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
