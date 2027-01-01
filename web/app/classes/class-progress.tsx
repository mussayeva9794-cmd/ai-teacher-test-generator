"use client";

import { useEffect, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { api } from "@/lib/client";
import { numberedSheets } from "@/lib/parent-sheets";
import type { ProgressData } from "@/lib/progress";
import { printedName, progressCsv, progressFileName, progressPages, shownScore, trendLabel } from "@/lib/progress-export";
import { formatDate } from "@/lib/i18n/format";
import { serverMessage } from "@/lib/i18n/server-message";
import { useI18n, useT } from "../i18n-provider";
import { ParentSheets } from "./parent-sheets";

const tone = (value: number) => value >= 85 ? "right" : value >= 50 ? "partly" : "wrong";

/** The paper version that is on the page for printing, and how to print one. */
export function usePaper<T extends string>() {
  const [printing, setPrinting] = useState<T | null>(null);

  // Phones go on reading the page after print() returns, so the paper version stays until the teacher is back on the page.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener("pointerdown", done);
    window.addEventListener("keydown", done);
    return () => { window.removeEventListener("pointerdown", done); window.removeEventListener("keydown", done); };
  }, [printing]);

  function print(what: T) {
    flushSync(() => setPrinting(what));
    window.print();
  }
  return { printing, print };
}

/** A class's results across tests, opened on request from the class card. */
export function ClassProgress({ classId, className }: { classId: string; className: string }) {
  const t = useT();
  const c = t.classes;
  const [data, setData] = useState<ProgressData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { printing, print } = usePaper<"table" | "sheets">();
  const numbered = data ? numberedSheets(data) : [];

  async function toggle() {
    if (data) { setData(null); return; }
    setLoading(true); setError("");
    try { setData(await api(`/api/classes/${classId}/progress`)); }
    catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", c.progressFailed)); }
    finally { setLoading(false); }
  }

  function download() {
    setError("");
    try {
      const words = { student: c.progressStudent, email: c.progressEmail, average: c.progressAverage, trend: c.progressTrend, pending: c.progressPending, truncated: c.progressTruncated };
      const url = URL.createObjectURL(new Blob([progressCsv(data!, words)], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = progressFileName(c.progress, className, formatDate("ru", new Date())); anchor.click();
      // Phones may start reading the file a little later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { setError(c.progressExportFailed); }
  }

  return <div className="stack">
    <div><button type="button" className="btn" disabled={loading} aria-expanded={Boolean(data)} onClick={() => void toggle()}>{loading ? c.progressLoading : data ? c.progressHide : c.progress}</button></div>
    {error && <p className="error small" role="alert">{error}</p>}
    {data && (data.columns.length ? <>
      <p className="muted small" style={{ margin: 0 }}>{c.progressLead}</p>
      {data.truncated && <p className="notice small" role="status">{c.progressTruncated}</p>}
      {data.rows.length > 0 && <div className="row progress-actions">
        <button type="button" className="btn" onClick={download}>{c.progressExport}</button>
        <button type="button" className="btn" onClick={() => print("table")}>{c.progressPrint}</button>
        <button type="button" className="btn" onClick={() => print("sheets")}>{c.parentSheets.title}</button>
      </div>}
      {numbered.length > 0 && <details className="small sheet-numbers">
        <summary>{c.parentSheets.numbers}</summary>
        <p className="muted">{c.parentSheets.numbersNote}</p>
        <ul>{numbered.map(({ number, email }) => <li key={email}>{c.parentSheets.number(number)}: {email}</li>)}</ul>
      </details>}
      <div className="heat-scroll" tabIndex={0} aria-label={c.progress}>
        <table className="heatmap progress-table">
          <thead><tr><th scope="col">{c.progressStudent}</th>{data.columns.map((test, i) => <th scope="col" key={test.id} title={test.title}>{i + 1}</th>)}<th scope="col">{c.progressAverage}</th><th scope="col">{c.progressTrend}</th></tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.email}>
            <th scope="row">{row.name ? <>{row.name}<span className="student-email muted small">{row.email}</span></> : row.email}</th>
            {row.cells.map((cell, i) => <td key={i} className={cell === null ? "heat-none" : cell === "pending" ? "heat-pending" : `heat-${tone(cell)}`} title={`${data.columns[i].title}: ${cell === null ? c.progressMissed : cell === "pending" ? c.progressPending : `${cell}%`}`}>{typeof cell === "number" ? shownScore(cell) : cell === "pending" ? "…" : <span className="sr-only">{c.progressMissed}</span>}</td>)}
            <td className="heat-total">{row.average === null ? "—" : `${row.average}%`}</td>
            <td className={row.trend === null ? "heat-total" : row.trend > 0 ? "heat-total trend-up" : row.trend < 0 ? "heat-total trend-down" : "heat-total"}>{trendLabel(row.trend)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <ol className="progress-tests small muted">{data.columns.map(test => <li key={test.id}>{test.title}</li>)}</ol>
    </> : <p className="muted small">{c.progressNone}</p>)}
    {printing && data && createPortal(printing === "table" ? <ProgressPaper data={data} className={className} /> : <ParentSheets data={data} className={className} />, document.body)}
  </div>;
}

/** The table on paper: up to 12 tests across, the rest in further tables; the header row repeats on every page. */
function ProgressPaper({ data: { columns, rows, truncated }, className }: { data: ProgressData; className: string }) {
  const { t, date } = useI18n();
  const c = t.classes;
  const pages = progressPages(columns.length);
  return <div className="progress-paper">{pages.map((tests, page) => {
    const last = page === pages.length - 1;
    return <section key={page}>
      <table>
        <colgroup><col />{tests.map(i => <col className="paper-score" key={i} />)}{last && <><col className="paper-total" /><col className="paper-total" /></>}</colgroup>
        <thead>
          <tr><th className="paper-title" colSpan={tests.length + (last ? 3 : 1)}><b>{className}</b> · {c.progress} · {date(new Date())}</th></tr>
          <tr><th scope="col">{c.progressStudent}</th>{tests.map(i => <th scope="col" key={i}>{i + 1}</th>)}{last && <><th scope="col">{c.progressAverage}</th><th scope="col">{c.progressTrend}</th></>}</tr>
        </thead>
        <tbody>{rows.map(row => <tr key={row.email}>
          <th scope="row">{printedName(row, rows)}</th>
          {tests.map(i => { const cell = row.cells[i]; return <td key={i}>{typeof cell === "number" ? shownScore(cell) : cell && "…"}</td>; })}
          {last && <><td>{row.average === null ? "—" : `${row.average}%`}</td><td>{trendLabel(row.trend)}</td></>}
        </tr>)}</tbody>
      </table>
      <ol start={tests[0] + 1}>{tests.map(i => <li key={i}>{columns[i].title}</li>)}</ol>
      {rows.some(row => tests.some(i => row.cells[i] === "pending")) && <p>… — {c.progressPending}</p>}
      {rows.some(row => tests.some(i => row.cells[i] === null)) && <p>{c.progressEmptyCell}</p>}
      {truncated && <p>{c.progressTruncated}</p>}
    </section>;
  })}</div>;
}
