"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TeacherHeader } from "../../teacher-nav";
import { api } from "@/lib/client";
import { serverMessage } from "@/lib/i18n/server-message";
import { parsePastedQuestions } from "@/lib/paste-questions";
import { MAX_QUESTIONS } from "@/lib/question-order";
import { useT } from "../../i18n-provider";
import { PasteFields } from "../../tests/[id]/paste-questions";
import { TestLanguage, useTestLanguage } from "../test-language";

export default function CreateOwnPage() {
  const router = useRouter();
  const t = useT();
  const { create: c, written: w, own: o } = t;
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useTestLanguage();
  const [gradeLevel, setGradeLevel] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const result = parsePastedQuestions(text, MAX_QUESTIONS);
  const unsaved = Boolean(text.trim());
  const canLeave = () => !unsaved || window.confirm(o.confirmLeave);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  async function create(event: React.FormEvent) {
    event.preventDefault();
    // What was not recognised stays only on this page, so the teacher decides whether it is needed.
    if (result.skipped.length && !window.confirm(o.confirmSkipped(result.skipped.length))) return;
    setBusy(true); setError("");
    try { const { id } = await api<{ id: string }>("/api/tests", { method: "POST", body: JSON.stringify({ kind: "own", title, language, gradeLevel, text }) }); router.push(`/tests/${id}`); }
    catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", o.createFailed)); setBusy(false); }
  }
  return <div className="wrap"><TeacherHeader current="create" canLeave={canLeave} />
    <section className="page-head"><div className="eyebrow">{o.eyebrow}</div><h1>{o.title}</h1><p className="muted">{o.lead}</p><p className="small"><Link href="/create" onClick={event => { if (!canLeave()) event.preventDefault(); }}>{w.backToAi}</Link></p></section>
    <form onSubmit={create} className="grid cols-2 page-enter" style={{ alignItems: "start" }}><div className="panel stack">
      <label className="field">{w.workTitle}<input required maxLength={180} placeholder={o.titlePlaceholder} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <div className="grid cols-2"><TestLanguage value={language} onChange={setLanguage} /><label className="field">{c.grade}<input placeholder={c.gradePlaceholder} maxLength={80} value={gradeLevel} onChange={e => setGradeLevel(e.target.value)} /></label></div>
      <div className="stack paste-questions"><PasteFields t={t} text={text} onText={setText} result={result} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="btn primary" disabled={busy || !result.questions.length}>{busy ? w.creating : o.create}</button>
    </div>
    <aside className="panel soft"><div className="eyebrow">{w.howEyebrow}</div><h3>{o.howTitle}</h3><ol className="muted">{o.howSteps.map((step, i) => <li key={i} style={{ marginBottom: 8 }}>{step}</li>)}</ol><div className="divider" /><p className="small muted">{o.howNote}</p></aside></form>
  </div>;
}
