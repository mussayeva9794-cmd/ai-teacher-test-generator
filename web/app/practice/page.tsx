"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Brand } from "../brand";
import { EmptyIllustration } from "../illustrations";
import { LanguageSwitcher } from "../language-switcher";
import { useT } from "../i18n-provider";
import { MathText } from "../math-text";
import { TextSize } from "../text-size";
import { AnswerInput, type StudentQuestion } from "../s/[token]/answer-input";
import { api } from "@/lib/client";
import { browserClient } from "@/lib/supabase";
import { serverMessage } from "@/lib/i18n/server-message";

type Item = { test_id: string; question_id: string; title: string; topic: string | null };
type Result = { correct: boolean; right: string };

const newSeed = () => Math.floor(Math.random() * 1_000_000_000);

export default function PracticePage() {
  const router = useRouter();
  const t = useT();
  const p = t.practice;
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [current, setCurrent] = useState<Item | null>(null);
  const [seed, setSeed] = useState(0);
  const [question, setQuestion] = useState<StudentQuestion | null>(null);
  const [answer, setAnswer] = useState<unknown>("");
  const [result, setResult] = useState<Result | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const fail = (cause: unknown, fallback: string) => setError(serverMessage(t, cause instanceof Error ? cause.message : "", fallback));

  useEffect(() => {
    let active = true;
    browserClient().auth.getSession().then(({ data }) => {
      if (!data.session) { router.replace("/login?next=/practice"); return; }
      api<{ problems: Item[] }>("/api/practice").then(result => { if (active) setItems(result.problems); })
        .catch(cause => {
          if (!active) return;
          if (cause instanceof Error && cause.message === "Student account required.") { router.replace("/dashboard"); return; }
          fail(cause, p.loadFailed);
        }).finally(() => { if (active) setLoading(false); });
    }).catch(() => { if (active) { setError(p.loadFailed); setLoading(false); } });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  async function open(item: Item) {
    const next = newSeed();
    setBusy(true); setError(""); setResult(null); setHint(null); setAnswer("");
    try {
      const { question: loaded } = await api<{ question: StudentQuestion }>("/api/practice", { method: "POST", body: JSON.stringify({ test_id: item.test_id, question_id: item.question_id, seed: next, action: "new" }) });
      setCurrent(item); setSeed(next); setQuestion(loaded);
    } catch (cause) { fail(cause, p.taskFailed); }
    setBusy(false);
  }

  async function step(action: "check" | "hint") {
    if (!current) return;
    if (action === "check" && !String(answer || "").trim()) { setError(p.enterAnswer); return; }
    setBusy(true); setError("");
    try {
      const reply = await api<Result & { hint?: string }>("/api/practice", { method: "POST", body: JSON.stringify({ test_id: current.test_id, question_id: current.question_id, seed, action, answer }) });
      if (action === "check") setResult(reply); else setHint(reply.hint ?? "");
    } catch (cause) { fail(cause, p.taskFailed); }
    setBusy(false);
  }

  async function signOut() {
    await browserClient().auth.signOut({ scope: "local" });
    router.replace("/");
  }

  return <div className="wrap"><header className="topbar"><Brand /><LanguageSwitcher /><TextSize /><nav className="navlinks" aria-label={t.nav.main}><Link className="btn ghost" href="/my">{p.myTests}</Link><button className="btn ghost" onClick={() => void signOut()}>{t.nav.signOut}</button></nav></header>
    <section className="page-head"><div className="eyebrow">{p.eyebrow}</div><h1>{p.title}</h1><p className="muted">{p.lead}</p></section>
    {error && <div className="error" role="alert" style={{ marginBottom: 16 }}>{error}</div>}
    {loading ? <div className="panel">{t.common.loading}</div> : current && question ? <section className="panel stack page-enter">
      <button type="button" className="btn ghost" style={{ justifySelf: "start" }} onClick={() => { setCurrent(null); setQuestion(null); setError(""); }}>{p.back}</button>
      <div className="eyebrow">{p.fromTest(current.title)}</div>
      <h2 className="question-title"><MathText text={question.question} /></h2>
      <AnswerInput question={question} answer={answer} number={1} onAnswer={value => { setAnswer(value); setResult(null); }} />
      <div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void step("check")}>{p.check}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void step("hint")}>{p.hint}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void open(current)}>{p.newNumbers}</button>
      </div>
      {result && <div className={result.correct ? "success" : "error"} role="status"><b>{result.correct ? p.right : p.wrong}</b><br />{p.rightAnswer(result.right)}</div>}
      {hint !== null && <div className="panel soft"><div className="eyebrow">{p.hintTitle}</div><p style={{ margin: 0 }}><MathText text={hint || p.noHint} /></p></div>}
    </section> : items.length ? <div className="grid cols-2 page-enter">{items.map(item => <div className="panel stack" key={`${item.test_id}:${item.question_id}`}>
      <span className="eyebrow">{item.topic || t.my.test}</span><h3 style={{ margin: 0 }}>{p.fromTest(item.title)}</h3>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void open(item)}>{p.start}</button></div>)}</div>
      : <div className="panel soft empty-state page-enter draw-in"><EmptyIllustration /><div><h3>{p.emptyTitle}</h3><p className="muted">{p.emptyText}</p></div></div>}
  </div>;
}
