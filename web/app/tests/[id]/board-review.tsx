"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { correctText } from "@/lib/answer-format";
import { isCorrectOption, type BoardItem } from "@/lib/board-review";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { scrambledOrder } from "@/lib/scramble";
import type { Question } from "@/lib/types";
import { MathText } from "../../math-text";

/** The questions the class got wrong, one at a time, for the classroom projector. Never shows students. */
export function BoardReview({ t, items, variant, opener, onClose }: { t: Dictionary; items: BoardItem[]; variant: string; opener: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const p = t.testPage;
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const { stat, question, example, partial } = items[index];
  const percent = Math.round(stat.average * 100);
  const go = (next: number) => { if (items[next]) { setIndex(next); setShown(false); } };

  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Focus returns only once the layer is gone: leaving full screen would drop it.
    return () => { document.body.style.overflow = overflow; opener.current?.focus(); };
  }, [opener]);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    // On opening, and when the button just pressed became disabled at either end.
    if (!dialog.current?.contains(document.activeElement) || document.activeElement?.matches(":disabled")) dialog.current?.focus();
  }, [index]);
  useEffect(() => {
    if (shown) dialog.current?.querySelector(".board-right, .board-answer")?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") go(index - 1);
      if (event.key === "ArrowRight") go(index + 1);
      if (event.key !== "Tab") return;
      event.preventDefault();
      const buttons = [...dialog.current!.querySelectorAll<HTMLButtonElement>("button:enabled")].filter(button => button.offsetParent);
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons.at(event.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % buttons.length)?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Moved out of the panel, whose styles would otherwise confine a fixed layer.
  return createPortal(<div className="qr-overlay board" role="dialog" aria-modal="true" aria-label={p.boardTitle} tabIndex={-1} ref={dialog}>
    <div className="board-bar">
      <b>{variant && `${variant} · `}{p.question(stat.number)}</b><span>{p.boardCount(index + 1, items.length)}</span>
      <span className="board-tools">
        {document.fullscreenEnabled && <button type="button" className="btn board-full" onClick={() => { dialog.current?.focus(); void dialog.current?.requestFullscreen().catch(() => undefined); }}>{p.qrFullscreen}</button>}
        <button type="button" className="btn" onClick={onClose}>{p.qrClose}</button>
      </span>
    </div>
    <div className="board-body" aria-live="polite">
      <p className="board-solved">{partial ? p.itemSolved(percent, stat.graded) : p.boardSolved(percent)}</p>
      <h2><MathText text={question.question} /></h2>
      {example && <p className="board-solved">{p.boardExample}</p>}
      <Choices question={question} shown={shown} mark={p.correct} />
      {shown && (!question.options || question.explanation) && <div className="board-answer">
        {!question.options && <><b className="board-mark">{p.correct}</b><Answer question={question} /></>}
        {question.explanation && <><b className="board-mark">{p.explanation}</b><p><MathText text={question.explanation} /></p></>}
      </div>}
    </div>
    <div className="board-bar board-nav">
      <button type="button" className="btn" disabled={index === 0} onClick={() => go(index - 1)}>{t.common.back}</button>
      <button type="button" className="btn primary" onClick={() => setShown(!shown)}>{shown ? p.boardHide : p.boardShow}</button>
      <button type="button" className="btn" disabled={index === items.length - 1} onClick={() => go(index + 1)}>{p.boardNext}</button>
    </div>
  </div>, document.body);
}

/** What students choose from. Lists that hold the answer in their order come shuffled. */
function Choices({ question: q, shown, mark }: { question: Question; shown: boolean; mark: string }) {
  if (q.options) return <ol className="board-list" type="A">{q.options.map(option => {
    const right = shown && isCorrectOption(q, option);
    return <li key={option} className={right ? "board-right" : ""}><MathText text={option} />{right && <b className="board-mark">{mark}</b>}</li>;
  })}</ol>;
  const columns = q.type === "matching" ? [(q.pairs || []).map(pair => pair.left), scrambledOrder((q.pairs || []).map(pair => pair.right), q.id)]
    : q.type === "ordering" ? [scrambledOrder(q.items || [], q.id)] : [];
  return <div className="board-columns">{columns.map((column, i) => <ol className="board-list" type={q.type === "matching" && !i ? "1" : "A"} key={i}>{column.map(item => <li key={item}><MathText text={item} /></li>)}</ol>)}</div>;
}

function Answer({ question: q }: { question: Question }) {
  const lines = q.type === "matching" ? (q.pairs || []).map(pair => `${pair.left} — ${pair.right}`) : q.type === "ordering" ? q.items || [] : null;
  return lines ? <ol className="board-list">{lines.map(line => <li key={line}><MathText text={line} /></li>)}</ol> : <p><MathText text={correctText(q)} /></p>;
}
