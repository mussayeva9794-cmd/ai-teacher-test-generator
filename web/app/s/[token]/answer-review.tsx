"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import type { ReviewItem } from "@/lib/assessment";
import type { DictationRecord } from "@/lib/dictation";
import { compareTexts } from "@/lib/dictation";
import { allCorrect, hasSolution, isMistake } from "@/lib/review-mistakes";
import { DictationMarkup } from "../../dictation-markup";
import { MathText } from "../../math-text";
import { useT } from "../../i18n-provider";

/**
 * The after-submission review, shown only when the teacher allowed it. "My
 * mistakes" leaves only the mistakes and keeps their answers closed, so the
 * student can try again before looking.
 */
export function AnswerReview({ items }: { items: ReviewItem[] }) {
  const t = useT();
  const st = t.student;
  const uid = useId();
  const [onlyMistakes, setOnlyMistakes] = useState(false);
  const mistakes = items.filter(isMistake).length;
  const practising = onlyMistakes && mistakes > 0;
  // Compares dictation texts, and the page around may re-render every second.
  const praise = useMemo(() => allCorrect(items), [items]);
  const verdict = (score: number | null, checked: boolean) => score === null ? ["pending", checked ? st.reviewChecked : st.reviewPending]
    : score >= 1 ? ["right", st.reviewRight] : score > 0 ? ["partly", st.reviewPartly] : ["wrong", st.reviewWrong];
  return <section className="stack answer-review" aria-label={st.reviewTitle}>
    <h2>{st.reviewTitle}</h2>
    {mistakes > 0 && <div className="tabs review-tabs" role="group" aria-label={st.reviewFilter}>
      <button type="button" className={practising ? "" : "active"} aria-pressed={!practising} onClick={() => setOnlyMistakes(false)}>{st.reviewAll}</button>
      <button type="button" className={practising ? "active" : ""} aria-pressed={practising} onClick={() => setOnlyMistakes(true)}>{st.reviewMistakes(mistakes)}</button>
    </div>}
    {practising && <p className="notice review-hint">{st.reviewTryAgain}</p>}
    {praise && <p className="success review-hint">{st.reviewNoMistakes}</p>}
    {items.map((item, i) => {
      if (practising && !isMistake(item)) return null;
      const [kind, label] = verdict(item.score, item.checked);
      const numberId = `${uid}-${i}`;
      // Everything that gives the answer away, the marks inside a dictation included.
      const solution = <>
        {item.dictation ? item.given && <DictationMarks record={item.dictation} given={item.given} />
          : kind !== "right" && item.correct && <p><span className="muted">{st.reviewCorrect}: </span><b>{item.correct}</b></p>}
        {item.explanation && <p className="muted small">{item.explanation}</p>}
      </>;
      return <article className={`panel review-item review-${kind}`} key={item.id}>
        <div className="row"><span className="eyebrow" id={numberId}>{st.questionOf(i + 1, items.length)}</span><span className="review-verdict">{label}</span></div>
        <p className="review-question"><MathText text={item.question} /></p>
        {item.dictation && <p><b>{t.written.grade(item.dictation.grade)}</b> · {t.written.errorsSummary(item.dictation.spelling, item.dictation.punctuation)}</p>}
        {item.dictation && !item.given && !practising && <i className="muted">{st.reviewNoAnswer}</i>}
        {(practising || !item.dictation) && <p className={item.dictation && "dict-text"}><span className="muted">{st.reviewYour}: </span>{item.given || <i className="muted">{st.reviewNoAnswer}</i>}</p>}
        {!practising ? solution : hasSolution(item) && <SelfCheck describedBy={numberId}>{solution}</SelfCheck>}
      </article>;
    })}
  </section>;
}

/** Keeps the solution closed until the student asks for it. The button stays in place, so focus does too. */
function SelfCheck({ describedBy, children }: { describedBy: string; children: ReactNode }) {
  const st = useT().student;
  const id = useId();
  const [open, setOpen] = useState(false);
  return <><button type="button" className="btn review-reveal" aria-expanded={open} aria-controls={id} aria-describedby={describedBy} onClick={() => setOpen(!open)}>{open ? st.reviewHide : st.reviewShow}</button>
    <div className="review-solution" id={id} hidden={!open}>{open && children}</div></>;
}

/** The student's dictation with its mistakes marked, aligned once. */
function DictationMarks({ record, given }: { record: DictationRecord; given: string }) {
  const { ops, errors } = useMemo(() => compareTexts(record.reference, given, record.mode), [record, given]);
  return <DictationMarkup ops={ops} errors={errors} marks={record.marks} />;
}
