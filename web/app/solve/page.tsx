"use client";

import { useState } from "react";
import { TeacherHeader } from "../teacher-nav";
import { api } from "@/lib/client";
import { serverMessage } from "@/lib/i18n/server-message";
import { useI18n } from "../i18n-provider";
import { MathText } from "../math-text";

const LANGUAGE = { ru: "russian", kk: "kazakh", en: "english" } as const;

export default function SolvePage() {
  const { t, locale } = useI18n();
  const s = t.math.solve;
  const [problem, setProblem] = useState("");
  const [solution, setSolution] = useState<{ steps: string[]; answer: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function solve(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setSolution(null);
    try { setSolution(await api("/api/solve", { method: "POST", body: JSON.stringify({ problem, language: LANGUAGE[locale] }) })); }
    catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", s.failed)); }
    setBusy(false);
  }
  return <div className="wrap"><TeacherHeader current="solve" />
    <section className="page-head"><div className="eyebrow">{s.eyebrow}</div><h1>{s.title}</h1><p className="muted">{s.lead}</p></section>
    <div className="grid cols-2 page-enter" style={{ alignItems: "start" }}>
      <form className="panel stack" onSubmit={solve}>
        <label className="field">{s.problemLabel}<textarea required rows={6} maxLength={2000} value={problem} placeholder={s.problemPlaceholder} onChange={e => setProblem(e.target.value)} /></label>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="btn primary" disabled={busy || !problem.trim()}>{busy ? s.running : s.run}</button>
      </form>
      <aside className="panel soft stack" aria-live="polite">
        {solution && <><div className="eyebrow">{s.resultTitle}</div>
          <ol>{solution.steps.map((step, i) => <li key={i}><MathText text={step} /></li>)}</ol>
          <p><b>{s.answerLabel}: <MathText text={solution.answer} /></b></p>
          <p className="notice small">{s.checkNote}</p></>}
      </aside>
    </div>
  </div>;
}
