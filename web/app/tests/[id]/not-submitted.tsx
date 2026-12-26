"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { completeAttempts, notSubmitted, type SubmittedAttempt } from "@/lib/not-submitted";
import type { ClassRow } from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionaries";

const SHOWN = 8;

function ClassList({ p, row }: { p: Dictionary["testPage"]; row: ReturnType<typeof notSubmitted>["classes"][number] }) {
  const [copied, setCopied] = useState<string | null>(""); // null: the browser refused
  const text = row.missing.join("\n");
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(null));
  return <div className="list-item not-submitted">
    <div className="row"><div><b>{row.name}</b><div className="small">{row.missing.length ? p.missingCount(row.missing.length, row.total) : p.missingNone}</div></div>{row.missing.length > 0 && <button type="button" className="btn" aria-label={`${p.missingCopy}: ${row.name}`} onClick={() => void copy()}>{p.missingCopy}</button>}</div>
    <div className="small" role="status">{copied === null ? p.missingCopyFailed : copied && copied === text ? p.missingCopied : ""}</div>
    {row.missing.length > 0 && <ul>{row.missing.slice(0, SHOWN).map(name => <li key={name}>{name}</li>)}</ul>}
    {row.missing.length > SHOWN && <details open={copied === null}>
      <summary className="btn" style={{ display: "inline-block" }} aria-label={`${p.missingAll(row.missing.length)} (${row.name})`}>{p.missingAll(row.missing.length)}</summary>
      <ul>{row.missing.slice(SHOWN).map(name => <li key={name}>{name}</li>)}</ul>
    </details>}
  </div>;
}

/** Students of the test's classes with no submitted work; follows the page's own results polling. */
export function NotSubmitted({ p, testId, links, pageClasses, attempts, count }: {
  p: Dictionary["testPage"]; testId: string; links: Parameters<typeof notSubmitted>[0]; pageClasses: ClassRow[]; attempts: SubmittedAttempt[]; count: number;
}) {
  // null: not known in full, so nothing is shown rather than a wrong name.
  const [all, setAll] = useState<SubmittedAttempt[] | null>(null);
  const [roster, setRoster] = useState<{ classes: ClassRow[]; askedFor: string } | null>(null);
  const loadedBefore = useRef(attempts);
  // The count for which all attempts were requested: a failed load is expensive, so it is not repeated for the same count.
  const requested = useRef(-1);
  const data = all && roster && notSubmitted(links, roster.classes, all);
  const unknown = data?.unknown ?? "";
  // The roster is loaded when the block opens, for students it does not know, and after the page's own reload.
  useEffect(() => {
    let stale = false;
    requested.current = -1;
    api<{ classes: ClassRow[] }>("/api/classes")
      .then(result => { if (!stale) setRoster({ classes: result.classes, askedFor: unknown }); })
      .catch(() => { if (!stale) setRoster(null); });
    return () => { stale = true; };
  }, [pageClasses, unknown]);
  useEffect(() => {
    // Loaded before the block opened, perhaps long ago: wait for the next answer.
    if (attempts === loadedBefore.current) return;
    // The journal is paged; the whole list is loaded only when the pages seen do not add up.
    const complete = completeAttempts(all ?? [], attempts, count);
    if (complete) setAll(complete);
    if (complete || (!all && requested.current === count)) return;
    requested.current = count;
    api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`)
      .then(result => setAll(result.attempts))
      .catch(() => setAll(null));
  }, [attempts, count, testId]);
  if (!data?.classes.length || (unknown && unknown !== roster?.askedFor)) return null;
  const someMissing = data.classes.some(row => row.missing.length);
  return <section className="panel"><h3>{p.missingTitle}</h3>
    {someMissing && <p className="muted small" style={{ margin: 0 }}>{p.missingLead}</p>}
    {data.classes.map(row => <ClassList key={row.id} p={p} row={row} />)}
    {someMissing && data.outside > 0 && <p className="notice small" style={{ margin: "12px 0 0" }}>{p.missingOutside(data.outside)}</p>}
  </section>;
}
