"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { MIN_GAP } from "@/lib/class-compare";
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
  const compared = data ? [...data.topics, ...data.fine].flatMap(({ name, change }) => change ? [{ name, ...change }] : []) : [];
  const better = compared.filter(({ kind }) => kind === "better").sort((a, b) => (b.after - b.before) - (a.after - a.before));
  const changeNote = compared.length > 0 && <p className="muted small">{p.progress.note(MIN_GAP)}</p>;
  const improved = <ul>{better.map(({ name, before, after }) => <li key={name}>{name}: {p.progress.figures(before, after)}</li>)}</ul>;
  const fine = data && <ul>{data.fine.map(topic => <li key={topic.name}>{topic.name}: {topic.percent}% <span className="muted">({p.counts(topic.tests, topic.answers, topic.students)})</span><Change topic={topic} /></li>)}</ul>;
  return <div className="stack topic-groups">
    <div><button type="button" className="btn" disabled={loading} aria-expanded={Boolean(data)} onClick={() => void toggle()}>{loading ? c.progressLoading : data ? p.hide : p.title}</button></div>
    {error && <p className="error small" role="alert">{error}</p>}
    {data && (!data.works ? <p className="muted small">{c.progressNone}</p> : <>
      {judged && <>
        {allFine}
        <p className="muted small">{p.lead}</p>
        {changeNote}
        {better.length > 0 && <details className="small" open={better.length <= SHORT_LIST}><summary>{p.progress.improved(better.length)}</summary>{improved}</details>}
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
      {changeNote}
      {better.length > 0 && <><p><b>{p.progress.improved(better.length)}</b></p>{improved}</>}
      {data.topics.map(topic => <Topic topic={topic} paper key={topic.name} />)}
      {data.fine.length > 0 && <><p>{t.testPage.topicsRest}</p>{fine}</>}
      {data.few.length > 0 && <p>{p.few}: {data.few.map(topic => topic.name).join("; ")}. {p.fewLead(MIN_ANSWERS, data.minStudents)}</p>}
      {notes}
    </div>, document.body)}
  </div>;
}

/** How the topic went at first and lately, in words; nothing when the tests cannot be compared. */
function Change({ topic: { change } }: { topic: ClassTopic }) {
  const { t, date } = useI18n();
  const words = t.classes.topics.progress;
  return change ? <p className="small">{words[change.kind]}: {words.dated(change.before, date(change.from), change.after, date(change.to))}</p> : null;
}

/** One topic and who needs help with it: a few names at once, a long list on request. */
function Topic({ topic, paper }: { topic: ClassTopic; paper?: true }) {
  const t = useT();
  const { name, percent, tests, answers, students, weak } = topic;
  const p = t.classes.topics, below = t.testPage.topicsBelow(weak.length, students);
  const names = <p className="small">{weak.map((student, i) => <span key={i}>{student}{i < weak.length - 1 && ","} </span>)}</p>;
  return <div className="item-stat">
    <b>{name}</b>
    <p className="small"><b>{p.result(percent)}</b> <span className="muted">({p.counts(tests, answers, students)})</span></p>
    <Change topic={topic} />
    {weak.length > SHORT_LIST && !paper ? <details className="small"><summary>{below}</summary>{names}</details> : <><p className="muted small">{below}</p>{names}</>}
  </div>;
}
