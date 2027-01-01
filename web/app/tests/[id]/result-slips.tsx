"use client";

import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { readDictationRecord, schoolGrade } from "@/lib/dictation";
import { testLocale } from "@/lib/i18n/config";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { formatDate } from "@/lib/i18n/format";
import { variantLabel } from "@/lib/labels";
import { resultSlips, type Slip, type SlipMistake, type SlipWork } from "@/lib/result-slips";
import type { TestRow } from "@/lib/types";
import { useT } from "../../i18n-provider";
import { MathText } from "../../math-text";

type Props = { test: Pick<TestRow, "title" | "variants" | "language">; written: boolean; load: () => Promise<SlipWork[]> };

/** Opens the slips the teacher prints, cuts and hands out after the test. */
export function ResultSlips(props: Props) {
  const r = useT().resultSlips;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return <section className="panel stack">
    <div><button ref={opener} type="button" className="btn" onClick={() => setOpen(true)}>{r.title}</button></div>
    <p className="muted small" style={{ margin: 0 }}>{r.lead}</p>
    {open && <SlipsView {...props} opener={opener} onClose={() => setOpen(false)} />}
  </section>;
}

function SlipsView({ test, written, load, opener, onClose }: Props & { opener: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const t = useT();
  const r = t.resultSlips, p = t.testPage;
  const dialog = useRef<HTMLDivElement>(null);
  const [works, setWorks] = useState<SlipWork[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [withAnswers, setWithAnswers] = useState(true);
  const slips = useMemo(() => works && resultSlips(works, test.variants), [works, test.variants]);
  const pending = slips?.filter(slip => slip.percentage === null).length ?? 0;

  useEffect(() => {
    let current = true;
    setFailed(false);
    load().then(rows => { if (current) setWorks(rows); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [retries]);

  return <PrintDialog title={r.title} ready={Boolean(slips?.length)} dialog={dialog} opener={opener} onClose={onClose}>
    {failed ? <div className="error row" role="alert"><span>{p.resultsFailed}</span><button type="button" className="btn" onClick={() => { dialog.current?.focus(); setRetries(retries + 1); }}>{p.refresh}</button></div>
      : !slips ? <p role="status">{t.common.loading}</p>
      : !slips.length ? <p>{p.noAttempts}</p>
      : <div className="stack no-print">
        <label className="option"><input type="checkbox" checked={withAnswers} onChange={event => setWithAnswers(event.target.checked)} />{r.withAnswers}</label>
        {withAnswers && <p className="notice small">{r.answersNote}</p>}
        {pending > 0 && <p className="notice small">{r.pending(pending)}</p>}
      </div>}
    {slips?.map(slip => <SlipCard key={slip.id} slip={slip} title={test.title} language={test.language} variant={Object.keys(test.variants).length > 1} written={written} withAnswers={withAnswers} />)}
  </PrintDialog>;
}

type DialogProps = { title: string; ready: boolean; dialog: RefObject<HTMLDivElement | null>; opener: RefObject<HTMLButtonElement | null>; onClose: () => void; children: ReactNode };

/** A screen over the page with what will be printed; what is not for paper is marked `no-print`. */
export function PrintDialog({ title, ready, dialog, opener, onClose, children }: DialogProps) {
  const t = useT();
  useEffect(() => {
    // As in the student preview: the page behind stays out of reach of Tab and screen readers.
    const behind = [...document.body.children].filter(element => element !== dialog.current && !element.hasAttribute("inert"));
    behind.forEach(element => element.setAttribute("inert", ""));
    dialog.current?.focus();
    return () => {
      behind.forEach(element => element.removeAttribute("inert"));
      opener.current?.focus();
    };
  }, [dialog, opener]);

  return createPortal(<div className="qr-overlay slips" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialog} onKeyDown={event => { if (event.key === "Escape") onClose(); }}>
    <div className="board-bar no-print">
      <b>{title}</b>
      <span className="row" style={{ marginLeft: "auto" }}>
        <button type="button" className="btn primary" disabled={!ready} onClick={() => window.print()}>{t.print.print}</button>
        <button type="button" className="btn" onClick={onClose}>{t.testPage.qrClose}</button>
      </span>
    </div>
    <div className="slips-body">{children}</div>
  </div>, document.body);
}

type CardProps = { slip: Slip; title: string; language: string; variant: boolean; written: boolean; withAnswers: boolean };

/** Read by students and parents, so it is in the language of the test, like the printed test itself. */
const SlipCard = memo(function SlipCard({ slip, title, language, variant, written, withAnswers }: CardProps) {
  const locale = testLocale(language);
  const s = dictionaries[locale];
  const r = s.resultSlips, p = s.testPage;
  const { percentage, points } = slip;
  const about = [title, variant && variantLabel(slip.variant, s), formatDate(locale, slip.submitted)].filter(Boolean).join(" · ");
  const score = percentage === null ? r.notFinal
    : written ? s.written.resultGrade(schoolGrade(percentage), percentage)
    : `${points ? `${r.points(points.earned, points.max)} · ` : ""}${percentage}%`;
  // A formula never spans two lines, so single dollar signs of two questions do not meet.
  const names = (list: Slip["more"]) => [...new Set(list.map(({ number, text }) => number === null ? p.journalRemoved : `${p.question(number)}${text ? ` (${text})` : ""}`))].join(",\n");
  const lines = [[r.more, names(slip.more)], [r.waiting, names(slip.waiting)], [r.inTotal, names(slip.inTotal)], [r.topics, slip.topics.join(", ")]];

  function mistake({ key, number, text, changed, given, correct, score, math, dictation }: SlipMistake) {
    const record = readDictationRecord(dictation);
    const percent = `${Math.round(score * 100)}%`;
    const verdict = dictation ? percent : score > 0 ? `${s.student.reviewPartly} · ${percent}` : given ? s.student.reviewWrong : "";
    const answer = !given ? p.noAnswer : record ? s.written.errorsSummary(record.spelling, record.punctuation) : p.answer(given);
    return <li key={key}>
      <p><b>{number === null ? p.journalRemoved : p.question(number)}.</b> {changed ? p.journalChanged : text && <MathText text={text} />}</p>
      <p>{verdict && `${verdict} · `}{math ? <MathText text={answer} /> : answer}{withAnswers && correct && <> · <b><MathText text={`${p.correct}: ${correct}`} /></b></>}</p>
    </li>;
  }

  return <article className="slip" lang={locale}>
    <h2>{slip.name}</h2>
    {slip.email && <p>{slip.email}</p>}
    <p>{about}</p>
    <p><b>{score}</b></p>
    {slip.allRight && <p>{r.allRight}</p>}
    {slip.mistakes.length > 0 && <><h3>{r.mistakes}</h3>{slip.unsure && <p>{r.unsure}</p>}{slip.byHand && <p>{p.manualTotal(true)}</p>}<ul>{slip.mistakes.map(mistake)}</ul></>}
    {lines.map(([name, value]) => value && <p key={name}><b>{name}:</b> <MathText text={value} /></p>)}
    {slip.numbersOnly && <p>{r.numbersOnly}</p>}
  </article>;
});
