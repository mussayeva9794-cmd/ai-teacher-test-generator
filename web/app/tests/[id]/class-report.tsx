"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { classReport, questionTitle, reportText, type ReportAttempt } from "@/lib/class-report";
import type { TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";
import { MathText } from "../../math-text";

/** A summary of the results for the teacher's report. `revision` changes with the results and loads them again. */
export function ClassReport<T extends ReportAttempt>({ test, revision, load, onLoad }: { test: TestRow; revision: string; load: () => Promise<T[]>; onLoad: (attempts: T[]) => void }) {
  const { t, date } = useI18n();
  const r = t.classReport;
  const panelId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [attempts, setAttempts] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [copy, setCopy] = useState<"" | "done" | "failed">("");

  useEffect(() => {
    if (!open) return;
    let current = true;
    setFailed(false);
    load().then(rows => { if (current) { setAttempts(rows); onLoad(rows); setCopy(""); } })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [open, revision]);
  useEffect(() => { if (copy === "failed") { field.current?.focus(); field.current?.select(); } }, [copy]);

  const report = useMemo(() => attempts && classReport(test, attempts), [test.variants, attempts]);
  const text = report ? reportText(report, test, t, date) : "";
  async function copyText() {
    setCopy("");
    try { await navigator.clipboard.writeText(text); setCopy("done"); }
    catch { setCopy("failed"); }
  }

  return <section className="panel class-report">
    <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen(!open); setAttempts(null); setCopy(""); }}>{r.title}</button>
    <div id={panelId}>{open && (!report ? failed ? <p className="error" role="alert">{t.testPage.analyticsFailed}</p> : <p role="status">{t.common.loading}</p> : <div className="stack">
      <div><p><b>{r.counted(report.counted)}</b></p>{report.pending > 0 && <p className="notice small">{r.pending(report.pending)}</p>}</div>
      <dl className="report-bands">{report.bands.map(band => <div key={band.grade}><dt><b>{r.grade(band.grade)}</b> <span className="muted small">{band.from}–{band.to}%</span></dt><dd>{r.students(band.count)}</dd></div>)}</dl>
      <dl className="report-figures">{([
        [t.testPage.average, report.average, r.averageNote],
        [r.quality, report.quality.percent, r.shareNote("4–5", report.quality.count, report.counted)],
        [r.passed, report.passed.percent, r.shareNote("3–5", report.passed.count, report.counted)],
      ] as const).map(([name, value, note]) => <div key={name}><dt><b>{name}</b></dt><dd className="metric">{value}%</dd><dd className="muted small">{note}</dd></div>)}</dl>
      {report.worst.length > 0 && <div><h3>{r.worst}</h3>{report.worst.map(question => <div className="item-stat" key={`${question.variant}-${question.number}`}><b>{questionTitle(question, test, t)}</b><p><MathText text={question.text} /></p><p className="muted small">{t.testPage.itemSolved(question.percent, question.graded)}</p></div>)}</div>}
      <div><button type="button" className="btn primary" onClick={() => void copyText()}>{t.shareMessage.copy}</button></div>
      {copy === "done" && <div className="success small" role="status">{r.copied}</div>}
      {copy === "failed" && <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{r.title}<textarea ref={field} readOnly rows={12} value={text} /></label></>}
    </div>)}</div>
  </section>;
}
