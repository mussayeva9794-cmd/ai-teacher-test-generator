"use client";

import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { ReviewItem } from "@/lib/assessment";
import type { DictationRecord } from "@/lib/dictation";
import { compareTexts } from "@/lib/dictation";
import { allCorrect, hasSolution, isMistake } from "@/lib/review-mistakes";
import { isKazakhTest } from "@/lib/kazakh-keys";
import { asksForUnit, checkRetry, nextMark, retryQuestion, type RetryMark, type RetryQuestion, type RetryVerdict } from "@/lib/retry-mistakes";
import { DictationMarkup } from "../../dictation-markup";
import { MathText } from "../../math-text";
import { useT } from "../../i18n-provider";
import { AnswerInput } from "./answer-input";

/**
 * The after-submission review, shown only when the teacher allowed it. "My
 * mistakes" leaves only the mistakes, keeps their answers closed and lets the
 * student answer them again. That is practice: it stays on this page.
 */
export function AnswerReview({ items, questions, kazakh }: { items: ReviewItem[]; questions: ReadonlyMap<string, RetryQuestion>; kazakh: boolean }) {
  const t = useT();
  const st = t.student;
  const uid = useId();
  const [onlyMistakes, setOnlyMistakes] = useState(false);
  const mistakes = items.filter(isMistake).length;
  const hint = useRef<HTMLParagraphElement>(null);
  const [marks, setMarks] = useState<Record<string, RetryMark>>({});
  // Each new round leaves out what is already solved.
  const [round, setRound] = useState({ n: 0, solved: [] as string[] });
  const retries = useMemo(() => new Map(items.filter(isMistake).map(item => [item.id, retryQuestion(item, questions.get(item.id))])), [items, questions]);
  const keys = useMemo(() => kazakh || isKazakhTest(undefined, { questions: items }), [items, kazakh]);
  const checked = [...retries].filter(([, question]) => question).map(([id]) => id);
  const solved = checked.filter(id => marks[id] === "solved");
  const show = (only: boolean) => {
    if (only === onlyMistakes) return;
    setOnlyMistakes(only); setMarks({}); setRound({ n: 0, solved: [] });
  };
  const repeat = () => {
    setMarks(Object.fromEntries(solved.map(id => [id, "solved"]))); setRound({ n: round.n + 1, solved });
    hint.current?.focus();
  };
  const practising = onlyMistakes && mistakes > 0;
  // Compares dictation texts, and the page around may re-render every second.
  const praise = useMemo(() => allCorrect(items), [items]);
  const verdict = (score: number | null, checked: boolean) => score === null ? ["pending", checked ? st.reviewChecked : st.reviewPending]
    : score >= 1 ? ["right", st.reviewRight] : score > 0 ? ["partly", st.reviewPartly] : ["wrong", st.reviewWrong];
  return <section className="stack answer-review" aria-label={st.reviewTitle}>
    <h2>{st.reviewTitle}</h2>
    {mistakes > 0 && <div className="tabs review-tabs" role="group" aria-label={st.reviewFilter}>
      <button type="button" className={practising ? "" : "active"} aria-pressed={!practising} onClick={() => show(false)}>{st.reviewAll}</button>
      <button type="button" className={practising ? "active" : ""} aria-pressed={practising} onClick={() => show(true)}>{st.reviewMistakes(mistakes)}</button>
    </div>}
    {practising && <p className="notice review-hint" ref={hint} tabIndex={-1}>{st.reviewTryAgain}</p>}
    {praise && <p className="success review-hint">{st.reviewNoMistakes}</p>}
    {items.map((item, i) => {
      if (practising && (!isMistake(item) || round.solved.includes(item.id))) return null;
      const [kind, label] = verdict(item.score, item.checked);
      const numberId = `${uid}-${i}`;
      // Everything that gives the answer away, the marks inside a dictation included.
      const solution = <>
        {item.dictation ? item.given && <DictationMarks record={item.dictation} given={item.given} />
          : kind !== "right" && item.correct && <p><span className="muted">{st.reviewCorrect}: </span><b><MathText text={item.correct} /></b></p>}
        {item.explanation && <p className="muted small"><MathText text={item.explanation} /></p>}
      </>;
      return <article className={`panel review-item review-${kind}`} key={item.id}>
        <div className="row"><span className="eyebrow" id={numberId}>{st.questionOf(i + 1, items.length)}</span><span className="review-verdict">{label}</span></div>
        <p className="review-question"><MathText text={item.question} /></p>
        {item.dictation && <p><b>{t.written.grade(item.dictation.grade)}</b> · {t.written.errorsSummary(item.dictation.spelling, item.dictation.punctuation)}</p>}
        {item.dictation && !item.given && !practising && <i className="muted">{st.reviewNoAnswer}</i>}
        {(practising || !item.dictation) && <p className={item.dictation && "dict-text"}><span className="muted">{st.reviewYour}: </span>{item.given ? item.typed || item.dictation ? item.given : <MathText text={item.given} /> : <i className="muted">{st.reviewNoAnswer}</i>}</p>}
        {!practising ? solution : hasSolution(item) && <Retry key={round.n} correct={item.correct} question={retries.get(item.id) ?? null} unitHint={asksForUnit(retries.get(item.id), questions.get(item.id), item.correct)}
          number={i + 1} kazakh={keys} describedBy={numberId} mark={marks[item.id]} onMark={event => setMarks(all => ({ ...all, [item.id]: nextMark(all[item.id], event) }))}>{solution}</Retry>}
      </article>;
    })}
    {practising && checked.length > 0 && <div className="panel soft stack">
      <p role="status" className="review-hint"><b>{st.retrySummary(solved.length, checked.length)}</b></p>
      {checked.length < mistakes && <p className="muted small review-hint">{st.retryOwn(mistakes - checked.length)}</p>}
      {solved.length < checked.length && checked.every(id => marks[id]) && <button type="button" className="btn review-reveal" onClick={repeat}>{st.retryRepeat(checked.length - solved.length)}</button>}
    </div>}
  </section>;
}

type RetryProps = {
  question: RetryQuestion | null; unitHint: boolean; correct: string; number: number; kazakh: boolean; describedBy: string;
  mark?: RetryMark; onMark: (event: RetryMark) => void; children: ReactNode;
};

/** A new try at one mistake. The solution stays closed until the student solves it or asks for it; without a question to check there is only that button. */
function Retry({ question, unitHint, correct, number, kazakh, describedBy, mark, onMark, children }: RetryProps) {
  const st = useT().student;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState<unknown>();
  const [verdict, setVerdict] = useState<RetryVerdict | null>(null);
  const check = (event: FormEvent) => {
    event.preventDefault();
    if (!question) return;
    const result = checkRetry(question, correct, answer);
    setVerdict(result);
    if (result === "right") setOpen(true);
    if (result !== "empty") onMark(result === "right" ? "solved" : "tried");
  };
  const feedback = verdict && { empty: st.retryEmpty, right: mark === "shown" ? st.retrySeen : st.retryRight, wrong: st.retryWrong, differs: st.retryDiffers }[verdict];
  return <form className="stack retry" aria-describedby={describedBy} onSubmit={check}>
    {question && <fieldset className="written-fieldset"><legend className="muted">{st.retryTitle}</legend>
      {unitHint && <p className="muted small" id={`${id}-unit`}>{st.retryUnit}</p>}
      <AnswerInput question={question} answer={answer} number={number} kazakh={kazakh} hintId={unitHint ? `${id}-unit` : undefined} onAnswer={value => { setAnswer(value); setVerdict(null); }} /></fieldset>}
    {question && <div role="status">{feedback && <p className={verdict === "right" ? "success" : "notice"}>{feedback}</p>}</div>}
    <div className="retry-actions">
      {question && <button className="btn primary review-reveal" aria-describedby={describedBy}>{st.retryCheck}</button>}
      <button type="button" className="btn review-reveal" aria-expanded={open} aria-controls={id} aria-describedby={describedBy} onClick={() => { setOpen(!open); onMark("shown"); }}>{open ? st.reviewHide : st.reviewShow}</button>
    </div>
    <div className="review-solution" id={id} hidden={!open}>{open && children}</div>
  </form>;
}

/** The student's dictation with its mistakes marked, aligned once. */
function DictationMarks({ record, given }: { record: DictationRecord; given: string }) {
  const { ops, errors } = useMemo(() => compareTexts(record.reference, given, record.mode), [record, given]);
  return <DictationMarkup ops={ops} errors={errors} marks={record.marks} />;
}
