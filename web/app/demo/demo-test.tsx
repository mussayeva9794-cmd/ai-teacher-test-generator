"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { answerText, correctText } from "@/lib/answer-format";
import { demoVariant, isAnswered, translateAnswers } from "@/lib/demo-test";
import type { Locale } from "@/lib/i18n/config";
import { questionScore } from "@/lib/scoring";
import { previewVariant } from "@/lib/student-preview";
import { useI18n } from "../i18n-provider";
import { MathText } from "../math-text";
import { AnswerInput } from "../s/[token]/answer-input";

type Given = { locale: Locale; answers: Record<string, unknown> };

/** A sample test with the student page's own controls and look. Answers live only here: nothing is sent or saved. */
export function DemoTest() {
  const { locale, t } = useI18n();
  const d = t.demo;
  const st = t.student;
  const [given, setGiven] = useState<Given>({ locale, answers: {} });
  const [checked, setChecked] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const variant = useMemo(() => demoVariant(locale), [locale]);
  const shown = useMemo(() => previewVariant(variant, "demo").questions, [variant]);
  const answers = translateAnswers(given.answers, given.locale, locale);
  const count = variant.questions.length;
  const complete = variant.questions.filter(q => isAnswered(answers[q.id])).length;
  const right = variant.questions.filter(q => questionScore(q, answers[q.id]) >= 1).length;

  // The page changes under the button, so focus moves to the heading and screen readers read the result.
  function show(result: boolean) {
    flushSync(() => { setChecked(result); if (!result) setGiven({ locale, answers: {} }); });
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  return <main className="stack">
    <section className="page-head"><div className="eyebrow">{checked ? st.reviewTitle : d.eyebrow}</div>
      <h1 ref={heading} tabIndex={-1} style={{ fontSize: "clamp(1.8rem,5vw,3rem)" }}>{checked ? d.score(right, count) : d.title}</h1>
      {!checked ? <p className="muted">{d.lead}</p> : complete < count && <p className="muted">{d.noAnswer}: {count - complete}</p>}</section>
    <p className="notice small">{d.note}</p>
    {checked ? <>
      {variant.questions.map((q, i) => {
        const answer = answers[q.id];
        const score = questionScore(q, answer);
        const [kind, label] = !isAnswered(answer) ? ["pending", d.noAnswer] : score >= 1 ? ["right", st.reviewRight] : score > 0 ? ["partly", st.reviewPartly] : ["wrong", st.reviewWrong];
        return <article className={`panel review-item review-${kind}`} key={q.id}>
          <div className="row"><span className="eyebrow">{st.questionOf(i + 1, count)}</span><span className="review-verdict">{label}</span></div>
          <p className="review-question"><MathText text={q.question} /></p>
          {kind !== "pending" && <p><span className="muted">{st.reviewYour}: </span><MathText text={answerText(q, answer)} /></p>}
          {kind !== "right" && <p><span className="muted">{st.reviewCorrect}: </span><b><MathText text={correctText(q)} /></b></p>}
          <p className="muted small"><MathText text={q.explanation} /></p>
        </article>;
      })}
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>{d.teacherTitle}</h2>
        <ul className="stack" style={{ margin: 0, paddingLeft: "1.3em" }}>{d.teacherPoints.map(point => <li key={point}>{point}</li>)}</ul>
        <p className="muted small">{t.login.signupLead}</p>
        <div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>
          <Link className="btn primary" href="/login?mode=signup">{t.home.startWork}</Link>
          <button type="button" className="btn" onClick={() => show(false)}>{d.again}</button>
        </div>
      </section>
    </> : <>
      <div className="row small muted"><span>{st.progress(complete, count)}</span></div>
      <div className="progress" role="progressbar" aria-label={st.progress(complete, count)} aria-valuenow={complete} aria-valuemax={count}><span style={{ width: `${complete / count * 100}%` }} /></div>
      {shown.map((q, i) => <section className="panel student-card stack" key={q.id}>
        <div className="eyebrow">{st.questionOf(i + 1, count)}</div>
        <h2 className="question-title"><MathText text={q.question} /></h2>
        <AnswerInput question={q} answer={answers[q.id]} number={i + 1} onAnswer={answer => setGiven({ locale, answers: { ...answers, [q.id]: answer } })} />
      </section>)}
      <button type="button" className="btn primary" onClick={() => show(true)}>{t.practice.check}</button>
    </>}
  </main>;
}
