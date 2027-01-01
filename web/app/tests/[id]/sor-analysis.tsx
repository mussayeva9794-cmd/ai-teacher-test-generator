"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { firstClass, markGroups, type MarkLink } from "@/lib/mark-list";
import { SOR_FIELDS, sorFacts, sorLists, sorReport, sorText, type SorNotes, type SorWork } from "@/lib/sor-analysis";
import type { ClassRow, TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";
import { loadClasses, markGroupName } from "./mark-list";
import { PrintDialog } from "./result-slips";

// typed: the texts by class and field, and the class chosen last.
type Props = { test: TestRow; links: MarkLink[]; load: () => Promise<SorWork[]>; typed: Record<string, string>; onType: (key: string, value: string) => void };
type ViewProps = Props & { title: string; opener: RefObject<HTMLButtonElement | null>; onClose: () => void };

/** Opens the written analysis of a summative assessment. */
export function SorAnalysis(props: Props) {
  const { t } = useI18n();
  const title = t.sor.title(Object.values(t.labels.assessmentKind).join("/"));
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return <section className="panel stack">
    <div><button ref={opener} type="button" className="btn" onClick={() => setOpen(true)}>{title}</button></div>
    <p className="muted small" style={{ margin: 0 }}>{t.sor.lead}</p>
    {open && <SorView {...props} title={title} opener={opener} onClose={() => setOpen(false)} />}
  </section>;
}

function SorView({ test, links, load, title, typed, onType, opener, onClose }: ViewProps) {
  const { t, date } = useI18n();
  const s = t.sor, p = t.testPage;
  const dialog = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<{ works: SorWork[]; classes: ClassRow[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [copied, setCopied] = useState({ text: "", ok: true }); // tied to the text it was about, as in the marks for the journal

  useEffect(() => {
    let current = true;
    setFailed(false);
    Promise.all([load(), loadClasses(links)]).then(([works, classes]) => {
      if (current) setData({ works, classes });
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [retries]);

  const groups = useMemo(() => data ? markGroups(links, data.classes, data.works) : [], [data, links]);
  const groupId = typed.group === "" || groups.some(group => group.id === typed.group) ? typed.group : firstClass(groups, data?.works ?? []);
  const report = useMemo(() => data && sorReport(test, data.works, groups, groups.find(group => group.id === groupId), t), [data, test.variants, groups, groupId, t]);
  // Every class has texts of its own.
  const noteKey = (field: string) => `${groupId} ${field}`;
  const notes: SorNotes = { subject: typed.subject ?? "", difficulties: typed[noteKey("difficulties")] ?? "", reasons: typed[noteKey("reasons")] ?? "", plan: typed[noteKey("plan")] ?? "" };
  const text = report?.summary ? sorText(report, test, notes, t, date) : "";
  async function copy() {
    setCopied({ text: "", ok: true });
    try { await navigator.clipboard.writeText(text); setCopied({ text, ok: true }); }
    catch { setCopied({ text, ok: false }); }
  }

  return <PrintDialog title={title} ready={Boolean(text)} dialog={dialog} opener={opener} onClose={onClose}>
    {failed ? <div className="error row" role="alert"><span>{p.resultsFailed}</span><button type="button" className="btn" onClick={() => { dialog.current?.focus(); setRetries(retries + 1); }}>{p.refresh}</button></div>
      : !report ? <p role="status">{t.common.loading}</p>
      : <div className="stack no-print">
        {groups.length > 1 && <label className="field">{t.markList.group}<select value={groupId} onChange={event => onType("group", event.target.value)}><option value="">{t.markList.all}</option>{groups.map(group => <option key={group.id} value={group.id}>{markGroupName(group, t, date)}</option>)}</select></label>}
        {!report.wrote && <p>{p.noAttempts}</p>}
        {report.wrote > 0 && !text && <p className="notice small">{report.pending}</p>}
        {text && <>
          {report.stale && <p className="notice small">{p.rubricStale}</p>}
          <label className="field">{s.subject}<input value={notes.subject} maxLength={80} onChange={event => onType("subject", event.target.value)} /></label>
          {SOR_FIELDS.map(field => <label className="field" key={field}>{s.fields[field]}<textarea value={notes[field]} maxLength={2000} placeholder={s.hints[field]} onChange={event => onType(noteKey(field), event.target.value)} /></label>)}
          <p className="muted small">{s.unsaved}</p>
          <div><button type="button" className="btn" onClick={() => void copy()}>{t.shareMessage.copy}</button></div>
          {copied.text === text && (copied.ok ? <div className="success small" role="status">{t.classReport.copied}</div>
            : <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{title}<textarea autoFocus onFocus={event => event.target.select()} readOnly rows={12} value={text} /></label></>)}
        </>}
      </div>}
    {report && text && <article className="print-sheet sor-report">
      <h2>{report.title}</h2>
      {sorFacts(report, test, notes.subject, t, date).map(([name, value]) => <p key={name}><b>{name}:</b> {value || <i />}</p>)}
      {report.pending && <p><b>{report.pending}</b></p>}
      <table className="print-rubric">
        <caption>{s.levels}</caption>
        <tbody>{report.levels.map(({ name, range, students }) => <tr key={name}><th scope="row">{name} <span>{range}</span></th><td><b>{t.classReport.students(students.length)}</b>{students.length > 0 && <><br />{students.join(", ")}</>}</td></tr>)}</tbody>
      </table>
      {sorLists(report, t).map(({ title, lines }) => <section key={title}><h3>{title}</h3><ol>{lines.map((line, i) => <li key={i}>{line}</li>)}</ol></section>)}
      {SOR_FIELDS.map(field => <section key={field}><h3>{s.fields[field]}</h3>{notes[field].trim() ? <p>{notes[field].trim()}</p> : <div className="print-lines"><i /><i /><i /></div>}</section>)}
      <p className="sor-signature"><b>{t.awards.signerDefault}:</b> <i /></p>
    </article>}
  </PrintDialog>;
}
