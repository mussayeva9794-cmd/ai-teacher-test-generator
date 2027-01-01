"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { formatDate } from "@/lib/i18n/format";
import { variantLabel } from "@/lib/labels";
import { firstClass, markCsv, markGroups, markLabel, markList, markScale, markText, type MarkGroup, type MarkLink, type MarkWork } from "@/lib/mark-list";
import { progressFileName } from "@/lib/progress-export";
import type { ClassRow, TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";

export const markGroupName = ({ className, link }: MarkGroup, t: Dictionary, date: (value: string, style: "dateTime") => string) =>
  link ? `${variantLabel(link.variant_name, t)} · ${date(link.created_at, "dateTime")}${t.testPage.linkNoClass}` : className || t.testPage.linkClassFallback;

/** Without the class lists nobody can be said not to have submitted; a test given to no class does not need them. */
export const loadClasses = (links: MarkLink[]) => api<{ classes: ClassRow[] }>("/api/classes").then(result => result.classes)
  .catch(cause => { if (links.some(link => link.class_id)) throw cause; return []; });

/** The marks in alphabetical order, for the electronic journal. As in the class report, a new `revision` loads them again and old ones cannot be taken out. */
export function MarkList({ test, links, revision, load }: { test: Pick<TestRow, "title" | "variants">; links: MarkLink[]; revision: string; load: () => Promise<MarkWork[]> }) {
  const { t, date } = useI18n();
  const m = t.markList, p = t.testPage;
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ works: MarkWork[]; classes: ClassRow[] } | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [retries, setRetries] = useState(0);
  const [groupId, setGroupId] = useState<string | null>(null); // null: nothing to choose from yet; empty: all
  // Tied to the text it was about: once the list changes, the message goes.
  const [copied, setCopied] = useState({ text: "", ok: true });
  const [fileFailed, setFileFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setStatus("loading"); setCopied({ text: "", ok: true }); setFileFailed(false);
    Promise.all([load(), loadClasses(links)]).then(([works, rows]) => {
      if (!current) return;
      const found = markGroups(links, rows, works);
      // Chosen once, so that a later work of another class does not switch the list; again only when the choice is gone.
      setGroupId(id => id === "" || found.some(group => group.id === id) ? id : found.length > 1 ? firstClass(found, works) : null);
      setData({ works, classes: rows }); setStatus("ready");
    })
      .catch(() => { if (current) setStatus("failed"); });
    return () => { current = false; };
  }, [open, revision, retries, links]);

  const groups = useMemo(() => data ? markGroups(links, data.classes, data.works) : [], [data, links]);
  const chosen = groups.find(group => group.id === groupId);
  const rows = useMemo(() => data && markList(data.works, groups, chosen, test.variants, p.topicsNoName), [data, groups, chosen, test.variants, p]);
  const groupName = (group: MarkGroup) => markGroupName(group, t, date);
  // A single class or link is named in the heading too, unless some work came by a link not known here.
  const named = chosen ?? (groups.length === 1 && data?.works.every(work => groups[0].linkIds.includes(work.link_id)) ? groups[0] : undefined);
  const text = rows ? markText(rows, [m.title, test.title.trim() && t.shareMessage.test(test.title.trim()), named ? groupName(named) : ""], t) : "";
  async function copy() {
    setCopied({ text: "", ok: true });
    try { await navigator.clipboard.writeText(text); setCopied({ text, ok: true }); }
    catch { setCopied({ text, ok: false }); }
  }
  function download() {
    setFileFailed(false);
    try {
      const url = URL.createObjectURL(new Blob([markCsv(rows!, t)], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = progressFileName(`${m.title} ${test.title}`, named ? groupName(named) : "", formatDate("ru", new Date())); anchor.click();
      // Phones may start reading the file a little later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { setFileFailed(true); }
  }

  return <section className="panel stack mark-list">
    <div><button ref={toggle} type="button" className="btn" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen(!open); setData(null); }}>{m.title}</button></div>
    {open && <div id={panelId} className="stack">
      {status === "failed" && <div className="error row" role="alert"><p>{rows ? p.resultsRefreshFailed : p.resultsFailed}</p><button type="button" className="btn" onClick={() => { setRetries(retries + 1); toggle.current?.focus(); }}>{p.refresh}</button></div>}
      {rows && <>
        {groups.length > 1 && <label className="field">{m.group}<select value={chosen?.id ?? ""} onChange={event => setGroupId(event.target.value)}><option value="">{m.all}</option>{groups.map(group => <option key={group.id} value={group.id}>{groupName(group)}</option>)}</select></label>}
        {rows.some(row => row.grade) && <p className="muted small">{m.scale(markScale)}</p>}
        {rows.some(row => row.state === "done" && !row.grade) && <p className="muted small">{m.pointsNote}</p>}
        {rows.length ? <ol>{rows.map((row, i) => <li key={row.key}><span>{i + 1}. {row.name}</span>{row.state === "done" ? <b>{markLabel(row, t)}</b> : <span className="muted small">{markLabel(row, t)}</span>}</li>)}</ol> : <p>{p.noAttempts}</p>}
      </>}
      {rows && status === "ready" ? rows.length > 0 && <>
        <div className="row progress-actions"><button type="button" className="btn primary" onClick={() => void copy()}>{t.shareMessage.copy}</button><button type="button" className="btn" onClick={download}>{t.classes.progressExport}</button></div>
        {fileFailed && <div className="error small" role="alert">{t.classes.progressExportFailed}</div>}
        {copied.text === text && (copied.ok ? <div className="success small" role="status">{p.missingCopied}</div>
          : <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{m.title}<textarea autoFocus onFocus={event => event.target.select()} readOnly rows={12} value={text} /></label></>)}
      </> : status !== "failed" && <p role="status">{t.common.loading}</p>}
    </div>}
  </section>;
}
