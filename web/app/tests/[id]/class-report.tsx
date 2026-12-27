"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { classReport, questionTitle, reportText, type ReportAttempt } from "@/lib/class-report";
import type { TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";
import { MathText } from "../../math-text";

/** A summary of the results for the teacher's report. A new `revision` loads the results again; until they arrive the old figures cannot be copied. */
export function ClassReport<T extends ReportAttempt>({ test, revision, load, onLoad }: { test: TestRow; revision: string; load: () => Promise<T[]>; onLoad: (attempts: T[]) => void }) {
  const { t, date } = useI18n();
  const r = t.classReport, p = t.testPage;
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<T[] | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [retries, setRetries] = useState(0);
  const [copy, setCopy] = useState<"" | "done" | "failed">("");

  useEffect(() => {
    if (!open) return;
    let current = true;
    setStatus("loading"); setCopy("");
    load().then(rows => { if (current) { setAttempts(rows); onLoad(rows); setStatus("ready"); } })
      .catch(() => { if (current) setStatus("failed"); });
    return () => { current = false; };
  }, [open, revision, retries]);

  const report = useMemo(() => attempts && classReport(test, attempts), [test.variants, attempts]);
  const text = report ? reportText(report, test, t, date) : "";
  async function copyText() {
    setCopy("");
    try { await navigator.clipboard.writeText(text); setCopy("done"); }
    catch { setCopy("failed"); }
  }

  return <section className="panel stack class-report">
    <div><button ref={toggle} type="button" className="btn" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen(!open); setAttempts(null); }}>{r.title}</button></div>
    {open && <div id={panelId} className="stack">
      {status === "failed" && <div className="error row" role="alert"><p>{report ? p.resultsRefreshFailed : p.resultsFailed}</p><button type="button" className="btn" onClick={() => { setRetries(retries + 1); toggle.current?.focus(); }}>{p.refresh}</button></div>}
      {report && <>
      <p><b>{r.counted(report.counted)}</b></p>{report.pending > 0 && <p className="notice small">{r.pending(report.pending)}</p>}
      <dl>{report.bands.map(band => <div key={band.grade}><dt><b>{r.grade(band.grade)}</b></dt><dd className="muted small">{band.from}–{band.to}%</dd><dd>{r.students(band.count)}</dd></div>)}</dl>
      <dl>{([
        [p.average, report.average, r.averageNote],
        [r.quality, report.quality.percent, r.shareNote("4–5", report.quality.count, report.counted)],
        [r.passed, report.passed.percent, r.shareNote("3–5", report.passed.count, report.counted)],
      ] as const).map(([name, value, note]) => <div key={name}><dt><b>{name}</b></dt><dd className="metric">{value}%</dd><dd className="muted small">{note}</dd></div>)}</dl>
      {report.worst.length > 0 && <div><h3>{r.worst}</h3>{report.pending > 0 && <p className="muted small">{r.worstNote}</p>}{report.worst.map(question => <div className="item-stat" key={`${question.variant}-${question.number}`}><b>{questionTitle(question, t)}</b><p><MathText text={question.text} /></p><p className="muted small">{p.itemSolved(question.percent, question.graded)}</p></div>)}</div>}
      </>}
      {report && status === "ready" ? <>
        <div><button type="button" className="btn primary" onClick={() => void copyText()}>{t.shareMessage.copy}</button></div>
        {copy === "done" && <div className="success small" role="status">{r.copied}</div>}
        {copy === "failed" && <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{r.title}<textarea autoFocus onFocus={event => event.target.select()} readOnly rows={12} value={text} /></label></>}
      </> : status !== "failed" && <p role="status">{t.common.loading}</p>}
    </div>}
  </section>;
}
