"use client";

import { useMemo, useState } from "react";
import type { AnalyticsAttempt } from "@/lib/analytics";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { topicGroups, topicLines, topicNotes, topicText } from "@/lib/topic-groups";
import type { TestRow } from "@/lib/types";

/** Topics to repeat and the students who need each one, over all variants; nothing when the topics tell nothing. */
export function TopicGroups({ t, test, attempts }: { t: Dictionary; test: Pick<TestRow, "title" | "variants">; attempts: AnalyticsAttempt[] }) {
  const p = t.testPage;
  const data = useMemo(() => topicGroups(test.variants, attempts, p.topicsNoName), [test.variants, attempts, p]);
  // Tied to the text it was about: once the results change, the message goes.
  const [copied, setCopied] = useState({ text: "", ok: true });
  if (!data) return null;
  const notes = topicNotes(data, t).map(note => <p className="muted small" key={note}>{note}</p>);
  if (!data.groups.length) return <div className="stack topic-groups">{notes}</div>;
  const text = topicText(data, test.title, t);
  async function copy() {
    setCopied({ text: "", ok: true });
    try { await navigator.clipboard.writeText(text); setCopied({ text, ok: true }); }
    catch { setCopied({ text, ok: false }); }
  }
  return <details className="topic-groups">
    <summary>{p.topicsTitle} ({data.groups.length})</summary>
    <div className="stack">
      <p className="muted small">{p.topicsLead}</p>
      <div>{data.groups.map(topic => <div className="item-stat" key={topic.key}>
        <b>{topic.name}</b>
        {topicLines(topic, t).map(line => <p className="muted small" key={line}>{line}</p>)}
        <p>{topic.students.map((name, i) => <span key={i}>{name}{i < topic.students.length - 1 && ","} </span>)}</p>
      </div>)}</div>
      {notes}
      <div><button type="button" className="btn" onClick={() => void copy()}>{p.topicsCopy}</button></div>
      {copied.text === text && (copied.ok ? <div className="success small" role="status">{p.missingCopied}</div>
        : <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{p.topicsTitle}<textarea autoFocus onFocus={event => event.target.select()} readOnly rows={12} value={text} /></label></>)}
    </div>
  </details>;
}
