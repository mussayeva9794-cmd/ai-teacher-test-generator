"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { completeAttempts, notSubmitted, type SubmittedAttempt } from "@/lib/not-submitted";
import type { ClassRow } from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionaries";

/** Students of the test's classes with no submitted work; follows the page's own results polling. */
export function NotSubmitted({ t, testId, links, pageClasses, attempts, count, fresh, failed }: {
  t: Dictionary; testId: string; links: Parameters<typeof notSubmitted>[0]; pageClasses: ClassRow[]; attempts: SubmittedAttempt[]; count: number; fresh: boolean; failed: boolean;
}) {
  const p = t.testPage;
  const [copied, setCopied] = useState({ text: "", ok: true });
  // The journal is paged. The full load is only a cache, used when together with the current page it adds up
  // to the current count, so an answer that comes late can never put a student back on the list.
  const [all, setAll] = useState({ request: 0, journal: "", attempts: [] as SubmittedAttempt[] });
  const complete = completeAttempts(all.attempts, attempts, count);
  // The full load is expensive: whatever its answer, it is not repeated until the journal changes or the teacher asks.
  const journal = [count, ...attempts.map(attempt => attempt.id)].join();
  const asked = useRef({ request: 0, journal: "" });
  const [roster, setRoster] = useState<{ classes: ClassRow[]; askedFor: string } | null>(); // null: failed
  const data = complete && roster && notSubmitted(links, roster.classes, complete);
  const outside = data ? data.outside.join() : "";
  // The roster is loaded when the block opens, for attempts of accounts not on it, and after the page's own reload.
  useEffect(() => {
    let stale = false;
    asked.current.journal = "";
    api<{ classes: ClassRow[] }>("/api/classes")
      .then(result => { if (!stale) setRoster({ classes: result.classes, askedFor: outside }); })
      .catch(() => { if (!stale) setRoster(null); });
    return () => { stale = true; };
  }, [pageClasses, outside]);
  useEffect(() => {
    if (!fresh || complete || asked.current.journal === journal) return;
    const request = asked.current.request + 1;
    asked.current = { request, journal };
    const answer = (loaded?: SubmittedAttempt[]) => setAll(last => request > last.request ? { request, journal, attempts: loaded ?? last.attempts } : last);
    api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`).then(result => answer(result.attempts), () => answer());
  }, [fresh, journal, testId, pageClasses]);
  const ready = fresh && !failed && data && (!outside || outside === roster?.askedFor);
  if (ready && !data.classes.length) return null;
  return <section className="panel"><h3>{p.missingTitle}</h3>
    {!ready && <p className="muted small" role="status" style={{ margin: 0 }}>{failed || roster === null || (!complete && all.journal === journal) ? p.missingUnknown : t.common.loading}</p>}
    {ready && data.classes.map(row => {
      const text = row.missing.join("\n");
      const copy = () => navigator.clipboard.writeText(text).then(() => setCopied({ text, ok: true }), () => setCopied({ text, ok: false }));
      return <div key={row.id} className="list-item not-submitted">
        <div className="row"><div><b>{row.name}</b><div className="small">{text ? p.missingCount(row.missing.length, row.total) : row.total ? p.missingNone : p.classEmpty}</div></div>{text && <button type="button" className="btn" aria-label={`${t.shareMessage.copy}: ${row.name}`} onClick={() => void copy()}>{t.shareMessage.copy}</button>}</div>
        <div className="small" role="status">{!text || copied.text !== text ? "" : copied.ok ? p.missingCopied : t.shareMessage.copyFailed}</div>
        {text && <ul tabIndex={0} aria-label={row.name}>{row.missing.map(name => <li key={name}>{name}</li>)}</ul>}
      </div>;
    })}
    {ready && data.outside.length > 0 && data.classes.some(row => row.missing.length) && <p className="notice small" style={{ margin: "12px 0 0" }}>{p.missingOutside(data.outside.length)}</p>}
  </section>;
}
