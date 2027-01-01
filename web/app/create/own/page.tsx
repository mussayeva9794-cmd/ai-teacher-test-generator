"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TeacherHeader } from "../../teacher-nav";
import { api } from "@/lib/client";
import { serverMessage } from "@/lib/i18n/server-message";
import { readDocx } from "@/lib/docx-read";
import { clearOwnDraft, readOwnDraft, saveOwnDraft } from "@/lib/own-draft";
import { MAX_PASTE_LENGTH, parsePastedQuestions } from "@/lib/paste-questions";
import { MAX_QUESTIONS } from "@/lib/question-order";
import { browserClient } from "@/lib/supabase";
import { useT } from "../../i18n-provider";
import { PasteFields } from "../../tests/[id]/paste-questions";
import { TestLanguage, useTestLanguage } from "../test-language";

export default function CreateOwnPage() {
  const router = useRouter();
  const t = useT();
  const { create: c, written: w, own: o } = t;
  const [title, setTitle] = useState("");
  const [language, setLanguage, chosenLanguage] = useTestLanguage();
  const [gradeLevel, setGradeLevel] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wordInput = useRef<HTMLInputElement>(null);
  const [word, setWord] = useState({ reading: false, error: "", note: "" });
  const result = parsePastedQuestions(text, MAX_QUESTIONS);
  const unsaved = Boolean(text.trim());
  const [owner, setOwner] = useState("");
  const kept = useRef(false); // whether the draft below holds what is on the page
  const canLeave = () => kept.current || !unsaved || window.confirm(o.confirmLeave);
  // Back and a reload bring the draft back; it is read after the first render, which must match the server's.
  useEffect(() => {
    void browserClient().auth.getSession().then(({ data }) => {
      const id = data.session?.user.id ?? "", draft = readOwnDraft(id);
      setOwner(id);
      if (!draft) return;
      setTitle(current => current || draft.title); setGradeLevel(current => current || draft.gradeLevel);
      setText(current => current || draft.text); if (draft.language) setLanguage(draft.language);
    });
  }, []);
  useEffect(() => {
    if (owner && !busy) kept.current = saveOwnDraft(owner, { title, language: chosenLanguage, gradeLevel, text });
  }, [owner, busy, title, chosenLanguage, gradeLevel, text]);
  // The draft goes when its teacher signs out; without it, leaving asks first again.
  useEffect(() => {
    if (!owner) return;
    const { data } = browserClient().auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") { clearOwnDraft(); kept.current = false; setOwner(""); }
    });
    return () => data.subscription.unsubscribe();
  }, [owner]);
  // Closing the tab does lose the draft.
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  async function readWord(file: File) {
    setWord({ reading: true, error: "", note: "" });
    const read = await readDocx(file, o.wordMarks);
    const problem = "problem" in read ? read.problem : text.length + read.text.length > MAX_PASTE_LENGTH - 2 && "size";
    if (problem || "problem" in read) return setWord({ reading: false, error: o.wordProblems[problem || "type"], note: "" });
    setText(current => current.trim() ? `${current.trimEnd()}\n\n${read.text}` : read.text);
    setTitle(current => current || file.name.replace(/\.docx$/i, "").slice(0, 180));
    setWord({ reading: false, error: "", note: o.wordDone(read.pictures, read.formulas) });
  }
  async function create(event: React.FormEvent) {
    event.preventDefault();
    // What was not recognised stays only on this page, so the teacher decides whether it is needed.
    if (result.skipped.length && !window.confirm(o.confirmSkipped(result.skipped.length - result.extra, result.extra))) return;
    setBusy(true); setError("");
    try { const { id } = await api<{ id: string }>("/api/tests", { method: "POST", body: JSON.stringify({ kind: "own", title, language, gradeLevel, text }) }); clearOwnDraft(); router.push(`/tests/${id}`); }
    catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(message === "Could not save the work." ? o.createFailed : serverMessage(t, message, o.createFailed)); setBusy(false);
    }
  }
  return <div className="wrap"><TeacherHeader current="create" canLeave={canLeave} />
    <section className="page-head"><div className="eyebrow">{o.eyebrow}</div><h1>{o.title}</h1><p className="muted">{o.lead}</p><p className="small"><Link href="/create" onClick={event => { if (!canLeave()) event.preventDefault(); }}>{w.backToAi}</Link></p></section>
    <form onSubmit={create} className="grid cols-2 page-enter" style={{ alignItems: "start" }}><div className="panel stack">
      <label className="field">{w.workTitle}<input required maxLength={180} placeholder={o.titlePlaceholder} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <div className="grid cols-2"><TestLanguage value={language} onChange={setLanguage} /><label className="field">{c.grade}<input placeholder={c.gradePlaceholder} maxLength={80} value={gradeLevel} onChange={e => setGradeLevel(e.target.value)} /></label></div>
      <div className="stack">
        <button type="button" className="btn" style={{ justifySelf: "start" }} aria-describedby="word-hint" disabled={busy || word.reading} onClick={() => wordInput.current?.click()}>{word.reading ? t.common.loading : o.wordUpload}</button>
        {/* No "accept": phones may not know the type of a file saved from a messenger, and a .doc gets its own advice. */}
        <input ref={wordInput} type="file" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void readWord(file); }} />
        <p id="word-hint" className="muted small" style={{ margin: 0 }}>{o.wordHint}</p>
        {word.error && <p className="error small" role="alert">{word.error}</p>}
        {word.note && <p className="success small" role="status">{word.note}</p>}
      </div>
      <div className="stack paste-questions"><PasteFields t={t} text={text} onText={value => { setText(value); if (!value.trim()) setWord(current => ({ ...current, note: "" })); }} result={result} /></div>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="btn primary" disabled={busy || word.reading || !result.questions.length}>{busy ? w.creating : o.create}</button>
    </div>
    <aside className="panel soft"><div className="eyebrow">{w.howEyebrow}</div><h3>{o.howTitle}</h3><ol className="muted">{o.howSteps.map((step, i) => <li key={i} style={{ marginBottom: 8 }}>{step}</li>)}</ol><div className="divider" /><p className="small muted">{o.howNote}</p></aside></form>
  </div>;
}
