"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { completeAttempts, notSubmitted, type ClassNotSubmitted, type SubmittedAttempt } from "@/lib/not-submitted";
import type { ClassRow } from "@/lib/types";
import type { Dictionary } from "@/lib/i18n/dictionaries";

const SHOWN = 8;

function ClassList({ t, row }: { t: Dictionary; row: ClassNotSubmitted }) {
  const p = t.testPage;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(""); // null: the browser refused
  const names = row.missing.map(student => student.label).join("\n");
  async function copy() {
    const done = await navigator.clipboard.writeText(names).then(() => true).catch(() => false);
    setCopied(done ? names : null);
    if (!done) setOpen(true);
  }
  return <div className="list-item not-submitted">
    <div className="row"><div><b>{row.name}</b><div className="small">{row.missing.length ? p.missingCount(row.missing.length, row.total) : p.missingNone}</div></div>{row.missing.length > 0 && <button type="button" className="btn" aria-label={`${p.missingCopy}: ${row.name}`} onClick={() => void copy()}>{p.missingCopy}</button>}</div>
    <div className="small" role="status">{copied === null ? p.missingCopyFailed : copied && copied === names ? p.missingCopied : ""}</div>
    {row.missing.length > 0 && <ul>{(open ? row.missing : row.missing.slice(0, SHOWN)).map(student => <li key={student.id}>{student.label}</li>)}</ul>}
    {row.missing.length > SHOWN && <button type="button" className="btn" aria-expanded={open} aria-label={`${open ? p.missingLess : p.missingAll(row.missing.length)} (${row.name})`} onClick={() => setOpen(!open)}>{open ? p.missingLess : p.missingAll(row.missing.length)}</button>}
  </div>;
}

/** Students of the test's classes with no submitted work; follows the page's own results polling. */
export function NotSubmitted({ t, testId, links, classes, attempts, count, refresh }: {
  t: Dictionary; testId: string; links: Parameters<typeof notSubmitted>[0]; classes: ClassRow[]; attempts: SubmittedAttempt[]; count: number; refresh: () => Promise<void>;
}) {
  const p = t.testPage;
  // null: not known in full, so nothing is shown rather than a wrong name.
  const [all, setAll] = useState<SubmittedAttempt[] | null>(null);
  const loading = useRef(false);
  const failedAt = useRef(-1);
  const [settled, setSettled] = useState("");
  useEffect(() => {
    // The journal is paged; the whole list is loaded only when the pages seen do not add up.
    const complete = completeAttempts(all ?? [], attempts, count);
    if (complete) setAll(complete);
    // A failed load is expensive to repeat: wait until the count changes.
    if (complete || loading.current || failedAt.current === count) return;
    loading.current = true;
    api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`)
      .then(result => { failedAt.current = -1; setAll(result.attempts); }).catch(() => { failedAt.current = count; setAll(null); }).finally(() => { loading.current = false; });
  }, [attempts, count, testId]);
  const data = all && notSubmitted(links, classes, all);
  const unknown = data?.unknown ?? "";
  useEffect(() => {
    if (unknown && unknown !== settled) void refresh().then(() => setSettled(unknown));
  }, [unknown]);
  // Until the roster is loaded again, one of those students could be listed by mistake.
  if (!data?.classes.length || (unknown && unknown !== settled)) return null;
  const someMissing = data.classes.some(row => row.missing.length);
  return <section className="panel"><h3>{p.missingTitle}</h3>
    {someMissing && <p className="muted small" style={{ margin: 0 }}>{p.missingLead}</p>}
    {data.classes.map(row => <ClassList key={row.id} t={t} row={row} />)}
    {someMissing && data.outside > 0 && <p className="notice small" style={{ margin: "12px 0 0" }}>{p.missingOutside(data.outside)}</p>}
  </section>;
}
