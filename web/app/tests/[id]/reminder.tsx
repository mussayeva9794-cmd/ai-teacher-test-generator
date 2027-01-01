import { variantLabel } from "@/lib/labels";
import { reminderLink, reminderNames, reminderText } from "@/lib/reminder";
import type { ClassRow, TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";
import { MessagePanel, type MessageState } from "./share-message";

/** `base`: the ready text the teacher started to edit. */
export type ReminderState = MessageState & { base?: string };

/** A message for the class chat to the students of one class who have not submitted, or why there is none. */
export function Reminder({ test, links, group, missing, state = { open: false, draft: null }, onState }: {
  test: TestRow; links: Parameters<typeof reminderLink>[0]; group: ClassRow; missing: ClassRow["web_class_members"]; state?: ReminderState; onState: (state: ReminderState) => void;
}) {
  const { t, date } = useI18n(), r = t.reminder;
  const found = test.status === "published" ? reminderLink(links, group.id) : "unpublished";
  if (typeof found === "string") return <p className="muted small" style={{ margin: "12px 0 0" }}>{r[found]}</p>;
  const { link, open } = found;
  const { names, unnamed, shared } = reminderNames(missing, group.web_class_members);
  const ready = reminderText(test, link, names, missing.length);
  const notes = [
    open > 1 && r.several(open, variantLabel(link.variant_name, t), date(link.created_at, "dayTime")),
    unnamed > 0 && r.unnamed(unnamed),
    shared.length > 0 && r.shared(shared.join(", ")),
  ].filter(Boolean);
  return <MessagePanel label={r.open} about={group.name} ready={ready} state={state} onState={next => onState({ ...next, base: state.draft === null ? ready : state.base })}>
    {typeof link.outdated === "number" && <div className="notice small"><p><b>{t.testPage.linkOutdated(link.outdated)}</b></p><p>{r.outdated}</p></div>}
    {notes.length > 0 && <div className="muted small">{notes.map(note => <p key={String(note)}>{note}</p>)}</div>}
    {state.draft !== null && state.base !== ready && <div className="notice small"><p>{r.changed}</p><button type="button" className="btn" onClick={() => onState({ open: true, draft: null })}>{r.renew}</button></div>}
  </MessagePanel>;
}
