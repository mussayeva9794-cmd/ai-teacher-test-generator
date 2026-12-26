"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { completeAttempts, notSubmitted, type SubmittedAttempt } from "@/lib/not-submitted";
import type { ClassRow } from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionaries";

function ClassList({ t, row }: { t: Dictionary; row: ReturnType<typeof notSubmitted>["classes"][number] }) {
  const p = t.testPage;
  const [copied, setCopied] = useState<string | null>(""); // null: the browser refused
  const text = row.missing.join("\n");
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(null));
  return <div className="list-item not-submitted">
    <div className="row"><div><b>{row.name}</b><div className="small">{row.missing.length ? p.missingCount(row.missing.length, row.total) : row.total ? p.missingNone : p.classEmpty}</div></div>{row.missing.length > 0 && <button type="button" className="btn" aria-label={`${t.shareMessage.copy}: ${row.name}`} onClick={() => void copy()}>{t.shareMessage.copy}</button>}</div>
    <div className="small" role="status">{copied === null ? t.shareMessage.copyFailed : copied && copied === text ? p.missingCopied : ""}</div>
    {row.missing.length > 0 && <ul tabIndex={0} aria-label={row.name}>{row.missing.map(name => <li key={name}>{name}</li>)}</ul>}
  </div>;
}

/** Students of the test's classes with no submitted work; follows the page's own results polling. */
export function NotSubmitted({ t, testId, links, pageClasses, attempts, count, fresh, failed }: {
  t: Dictionary; testId: string; links: Parameters<typeof notSubmitted>[0]; pageClasses: ClassRow[]; attempts: SubmittedAttempt[]; count: number; fresh: boolean; failed: boolean;
}) {
  const p = t.testPage;
  // The journal is paged. The full load is only a cache, used when together with the current page it adds up
  // to the current count, so an answer that comes late can never put a student back on the list. null: failed.
  const [all, setAll] = useState<SubmittedAttempt[] | null>([]);
  const complete = completeAttempts(all ?? [], attempts, count);
  // The count for which a full load is under way or failed: it is expensive, so it is not repeated for the same count.
  const requested = useRef(-1);
  const [roster, setRoster] = useState<{ classes: ClassRow[]; askedFor: string } | null>(); // null: failed
  const data = complete && roster && notSubmitted(links, roster.classes, complete);
  const outside = data ? data.outside.join() : "";
  // The roster is loaded when the block opens, for attempts of accounts not on it, and after the page's own reload.
  useEffect(() => {
    let stale = false;
    requested.current = -1;
    api<{ classes: ClassRow[] }>("/api/classes")
      .then(result => { if (!stale) setRoster({ classes: result.classes, askedFor: outside }); })
      .catch(() => { if (!stale) setRoster(null); });
    return () => { stale = true; };
  }, [pageClasses, outside]);
  // Checked on every poll: an answer that does not add up is asked for again.
  useEffect(() => {
    if (!fresh || complete || requested.current === count) return;
    requested.current = count;
    api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`)
      .then(result => { requested.current = -1; setAll(result.attempts); })
      .catch(() => setAll(null));
  }, [fresh, attempts, count, testId, pageClasses]);
  const ready = fresh && !failed && data && (!outside || outside === roster?.askedFor);
  if (ready && !data.classes.length) return null;
  const someMissing = ready && data.classes.some(row => row.missing.length);
  return <section className="panel"><h3>{p.missingTitle}</h3>
    {!ready && <p className="muted small" role="status" style={{ margin: 0 }}>{failed || roster === null || (!complete && !all) ? p.noFreshData : t.common.loading}</p>}
    {someMissing && <p className="muted small" style={{ margin: 0 }}>{p.missingLead}</p>}
    {ready && data.classes.map(row => <ClassList key={row.id} t={t} row={row} />)}
    {someMissing && data.outside.length > 0 && <p className="notice small" style={{ margin: "12px 0 0" }}>{p.missingOutside(data.outside.length)}</p>}
  </section>;
}
