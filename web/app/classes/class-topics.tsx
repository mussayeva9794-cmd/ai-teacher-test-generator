"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { MIN_ANSWERS, type ClassTopic, type ClassTopicsData } from "@/lib/class-topics";
import { serverMessage } from "@/lib/i18n/server-message";
import { useI18n, useT } from "../i18n-provider";
import { usePaper } from "./class-progress";
import { WarmUp } from "./warm-up";

const FIRST_TOPICS = 10;
const SHORT_LIST = 5;

/** Topics the class knows worst over all its tests, opened on request from the class card. */
export function ClassTopics({ classId, className }: { classId: string; className: string }) {
  const { t, date } = useI18n();
  const c = t.classes, p = c.topics;
  const [data, setData] = useState<ClassTopicsData | null>(null);
  const [all, setAll] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { printing, print } = usePaper<"topics">();

  async function toggle() {
    if (data) { setData(null); return; }
    setLoading(true); setError(""); setAll(false);
    try { setData(await api(`/api/classes/${classId}/progress?topics=1`)); }
    catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", p.failed)); }
    finally { setLoading(false); }
  }

  const notes = data && [data.truncated && c.progressTruncated, data.unscored > 0 && `${t.testPage.topicsUnscored(data.unscored)}.`, data.unlabelled && t.testPage.topicsUnlabelled, data.fullMarks && t.testPage.topicsFullMarks]
    .map(note => note && <p className="muted small" key={note}>{note}</p>);
  const judged = data && data.topics.length + data.fine.length > 0;
  const allFine = judged && !data.topics.length && <p>{p.allFine}</p>;
  const fine = data && <ul>{data.fine.map(topic => <li key={topic.name}>{topic.name}: {topic.percent}% <span className="muted">({p.counts(topic.tests, topic.answers, topic.students)})</span></li>)}</ul>;
  return <div className="stack topic-groups">
    <div><button type="button" className="btn" disabled={loading} aria-expanded={Boolean(data)} onClick={() => void toggle()}>{loading ? c.progressLoading : data ? p.hide : p.title}</button></div>
    {error && <p className="error small" role="alert">{error}</p>}
    {data && (!data.works ? <p className="muted small">{c.progressNone}</p> : <>
      {judged && <>
        {allFine}
        <p className="muted small">{p.lead}</p>
        <div><button type="button" className="btn" onClick={() => print("topics")}>{p.print}</button></div>
        {data.topics.length > 0 && <WarmUp topics={data.topics} />}
        <div>{(all ? data.topics : data.topics.slice(0, FIRST_TOPICS)).map(topic => <Topic topic={topic} key={topic.name} />)}</div>
        {!all && data.topics.length > FIRST_TOPICS && <div><button type="button" className="btn" onClick={() => setAll(true)}>{p.all(data.topics.length)}</button></div>}
        {data.fine.length > 0 && <details className="small" open><summary>{t.testPage.topicsRest} {data.fine.length}</summary>{fine}</details>}
      </>}
      {!judged && !data.few.length && <p className="muted small">{p.none}</p>}
      {data.few.length > 0 && <details className="small" open={!judged}>
        <summary>{p.few} ({data.few.length})</summary>
        <p className="muted">{p.fewLead(MIN_ANSWERS, data.minStudents)}</p>
        <ul>{data.few.map(topic => <li key={topic.name}>{topic.name} <span className="muted">({p.counts(topic.tests, topic.answers, topic.students)})</span></li>)}</ul>
      </details>}
      {notes}
    </>)}
    {/* Every topic with its students, whatever is folded on screen. */}
    {printing && data && createPortal(<div className="progress-paper topic-groups">
      <p className="paper-title"><b>{className}</b> · {p.title} · {date(new Date())}</p>
      {allFine}
      <p>{p.lead}</p>
      {data.topics.map(topic => <Topic topic={topic} paper key={topic.name} />)}
      {data.fine.length > 0 && <><p>{t.testPage.topicsRest}</p>{fine}</>}
      {data.few.length > 0 && <p>{p.few}: {data.few.map(topic => topic.name).join("; ")}. {p.fewLead(MIN_ANSWERS, data.minStudents)}</p>}
      {notes}
    </div>, document.body)}
  </div>;
}

/** One topic and who needs help with it: a few names at once, a long list on request. */
function Topic({ topic: { name, percent, tests, answers, students, weak }, paper }: { topic: ClassTopic; paper?: true }) {
  const t = useT();
  const p = t.classes.topics, below = t.testPage.topicsBelow(weak.length, students);
  const names = <p className="small">{weak.map((student, i) => <span key={i}>{student}{i < weak.length - 1 && ","} </span>)}</p>;
  return <div className="item-stat">
    <b>{name}</b>
    <p className="small"><b>{p.result(percent)}</b> <span className="muted">({p.counts(tests, answers, students)})</span></p>
    {weak.length > SHORT_LIST && !paper ? <details className="small"><summary>{below}</summary>{names}</details> : <><p className="muted small">{below}</p>{names}</>}
  </div>;
}
