"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { completeAttempts, missingMembers, notSubmitted, type SubmittedAttempt } from "@/lib/not-submitted";
import { Reminder, type ReminderState } from "./reminder";
import type { ClassRow, TestRow } from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionaries";

/** Students of the test's classes with no submitted work; follows the page's own results polling. */
export function NotSubmitted({ t, test, links, pageClasses, attempts, count, fresh, failed }: {
  t: Dictionary; test: TestRow; links: Parameters<typeof Reminder>[0]["links"]; pageClasses: ClassRow[]; attempts: SubmittedAttempt[]; count: number; fresh: boolean; failed: boolean;
}) {
  const p = t.testPage, testId = test.id;
  // Kept here: a class is taken off the page for a moment while its list is being checked again.
  const [reminders, setReminders] = useState<Record<string, ReminderState>>({});
  const [copied, setCopied] = useState({ list: "", ok: true });
  // The journal is paged. The full load is only a cache, used when together with the current page it adds up
  // to the current count, so an answer that comes late can never put a student back on the list.
  const [all, setAll] = useState({ journal: "", attempts: [] as SubmittedAttempt[] });
  const complete = completeAttempts(all.attempts, attempts, count);
  const journal = [count, ...attempts.map(attempt => attempt.id)].join();
  const [roster, setRoster] = useState<{ classes: ClassRow[]; askedFor: string } | null>(); // null: failed
  const data = complete && roster && notSubmitted(links, roster.classes, complete);
  const outside = data ? data.outside.join() : "";
  // The roster is loaded when the block opens, for attempts of accounts not on it, and after the page's own reload.
  useEffect(() => {
    let stale = false;
    api<{ classes: ClassRow[] }>("/api/classes")
      .then(result => { if (!stale) setRoster({ classes: result.classes, askedFor: outside }); })
      .catch(() => { if (!stale) setRoster(null); });
    return () => { stale = true; };
  }, [pageClasses, outside]);
  // The full load is expensive: whatever its answer, it is not repeated until the journal changes or the teacher asks.
  useEffect(() => {
    if (!fresh || complete) return;
    let stale = false;
    api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`)
      .then(result => { if (!stale) setAll({ journal, attempts: result.attempts }); })
      .catch(() => { if (!stale) setAll(last => ({ ...last, journal })); });
    return () => { stale = true; };
  }, [fresh, journal, testId, pageClasses]);
  const ready = fresh && !failed && data && (!outside || outside === roster?.askedFor);
  if (ready && !data.classes.length) return null;
  return <section className="panel"><h3>{p.missingTitle}</h3>
    {!ready && <p className="muted small" role="status" style={{ margin: 0 }}>{failed || roster === null || (!complete && all.journal === journal) ? p.missingUnknown : t.common.loading}</p>}
    {ready && data.classes.map(row => {
      const text = row.missing.join("\n");
      const list = `${row.id}\n${text}`; // two classes may miss the same student
      const copy = () => navigator.clipboard.writeText(text).then(() => setCopied({ list, ok: true }), () => setCopied({ list, ok: false }));
      const group = roster!.classes.find(item => item.id === row.id)!;
      return <div key={row.id} className="list-item not-submitted">
        <div className="row"><div><b>{row.name}</b><div className="small">{text ? p.missingCount(row.missing.length, row.total) : row.total ? p.missingNone : p.classEmpty}</div></div>{text && <button type="button" className="btn" aria-label={`${t.shareMessage.copy}: ${row.name}`} onClick={() => void copy()}>{t.shareMessage.copy}</button>}</div>
        <div className="small" role="status">{!text || copied.list !== list ? "" : copied.ok ? p.missingCopied : t.shareMessage.copyFailed}</div>
        {text && <ul tabIndex={0} aria-label={row.name}>{row.missing.map(name => <li key={name}>{name}</li>)}</ul>}
        {text && <Reminder test={test} links={links} group={group} missing={missingMembers(group, complete!)} state={reminders[row.id]} onState={state => setReminders(all => ({ ...all, [row.id]: state }))} />}
      </div>;
    })}
    {ready && data.outside.length > 0 && data.classes.some(row => row.missing.length) && <p className="notice small" style={{ margin: "12px 0 0" }}>{p.missingOutside(data.outside.length)}</p>}
  </section>;
}
