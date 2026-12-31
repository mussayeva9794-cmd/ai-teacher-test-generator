"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { isKazakhTest } from "@/lib/kazakh-keys";
import { variantLabel } from "@/lib/labels";
import { previewVariant } from "@/lib/student-preview";
import type { TestRow } from "@/lib/types";
import { MathText } from "../../math-text";
import { AnswerInput } from "../../s/[token]/answer-input";

type Props = { t: Dictionary; test: TestRow; startWith: string; opener: RefObject<HTMLButtonElement | null>; onClose: () => void };

/** The test as students see it, with the edits on the screen. Answers live only here: nothing is sent or saved. */
export function StudentPreview({ t, test, startWith, opener, onClose }: Props) {
  const p = t.testPage;
  const [name, setName] = useState(startWith);
  const dialog = useRef<HTMLDivElement>(null);
  const names = Object.keys(test.variants);

  useEffect(() => {
    // The page behind stays out of reach of Tab and screen readers. The formula
    // keyboard is added to the body later, so it keeps working.
    const behind = [...document.body.children].filter(element => element !== dialog.current && !element.hasAttribute("inert"));
    behind.forEach(element => element.setAttribute("inert", ""));
    dialog.current?.focus();
    return () => {
      behind.forEach(element => element.removeAttribute("inert"));
      opener.current?.focus();
    };
  }, [opener]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    // Caught on the way down: the formula field keeps Escape to itself.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(<div className="qr-overlay student-preview" role="dialog" aria-modal="true" aria-label={p.previewOpen} tabIndex={-1} ref={dialog}><div className="student-shell">
    <div className="topbar"><b>{p.previewOpen}</b><button type="button" className="btn" onClick={onClose}>{p.qrClose}</button></div>
    <p className="notice small">{p.previewNote}</p>
    {names.length > 1 && <div className="tabs review-tabs">{names.map(item => <button type="button" key={item} className={item === name ? "active" : ""} aria-pressed={item === name} onClick={() => setName(item)}>{variantLabel(item, t)}</button>)}</div>}
    <Questions key={name} t={t} test={test} name={name} />
  </div></div>, document.body);
}

/** The same markup as the student page (app/s/[token]/page.tsx), all questions together. */
function Questions({ t, test, name }: { t: Dictionary; test: TestRow; name: string }) {
  const st = t.student;
  const variant = useMemo(() => previewVariant(test.variants[name], `preview:${name}`), [test.variants, name]);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const kazakh = isKazakhTest(test.language, variant);
  const count = variant.questions.length;
  const complete = variant.questions.filter(q => answers[q.id] !== undefined && answers[q.id] !== "").length;
  return <div className="stack">
    <section className="page-head"><div className="eyebrow">{[variantLabel(name, t), test.topic].filter(Boolean).join(" / ")}</div><h1 style={{ fontSize: "clamp(1.8rem,5vw,3rem)" }}>{test.title}</h1><p className="muted">{variant.instructions}</p></section>
    <div className="row small muted"><span>{st.progress(complete, count)}</span></div>
    <div className="progress" role="progressbar" aria-valuenow={complete} aria-valuemax={count}><span style={{ width: `${count ? complete / count * 100 : 0}%` }} /></div>
    {variant.questions.map((q, index) => <section className="panel student-card stack" key={q.id}>
      <div className="row"><div className="eyebrow">{st.questionOf(index + 1, count)}</div></div>
      <h2 className="question-title"><MathText text={q.question} /></h2>
      <AnswerInput question={q} answer={answers[q.id]} number={index + 1} kazakh={kazakh} onAnswer={answer => setAnswers(current => ({ ...current, [q.id]: answer }))} />
    </section>)}
  </div>;
}
