"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { correctText } from "@/lib/answer-format";
import type { BoardItem, BoardQuestion } from "@/lib/board-review";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { normalized } from "@/lib/scoring";
import { scrambledOrder } from "@/lib/scramble";
import { MathText } from "../../math-text";

type Props = { t: Dictionary; variant: string; opener: RefObject<HTMLButtonElement | null>; onClose: () => void } & ({ items: BoardItem[]; whole?: false } | { items: BoardQuestion[]; whole: true });

/** Questions one at a time for the classroom projector: those the class got wrong, or the whole test before anyone has taken it. Never shows students. */
export function BoardReview({ t, variant, opener, onClose, ...given }: Props) {
  const p = t.testPage;
  const [index, setIndex] = useState(0);
  const [{ items, whole }] = useState(given); // a question replaced meanwhile must not come with its answer open
  const [opened, setOpened] = useState<number[]>([]);
  const dialog = useRef<HTMLDivElement>(null);
  const shown = opened.includes(index);
  const item = items[index]; // none on the last screen of a whole test
  const last = whole ? items.length : items.length - 1;
  // Coming back in a whole test finds the answers already discussed still open.
  const go = (next: number) => { if (next >= 0 && next <= last) { setIndex(next); if (!whole) setOpened([]); } };
  const toggle = () => setOpened(shown ? opened.filter(at => at !== index) : [...opened, index]);

  // Focus returns only once the layer is gone: leaving full screen would drop it.
  useEffect(() => () => opener.current?.focus(), [opener]);
  // From the last to the first: every right answer when they fit on the screen, otherwise from the first one down.
  useEffect(() => { if (shown) [...dialog.current!.querySelectorAll(".board-right, .board-answer")].reverse().forEach(part => part.scrollIntoView({ block: "nearest" })); }, [shown]);
  // After the effect above: a question whose answer is already open starts from its wording too.
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    // On opening, and when the button just pressed is gone or became disabled at either end.
    if (!dialog.current?.contains(document.activeElement) || document.activeElement?.matches(":disabled")) dialog.current?.focus();
  }, [index]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape") onClose();
      // Presentation clickers send PageUp and PageDown; a long question scrolls to its edge first.
      const { scrollTop, clientHeight, scrollHeight } = dialog.current!;
      if (event.key === "ArrowLeft" || (event.key === "PageUp" && scrollTop <= 0)) { event.preventDefault(); go(index - 1); }
      if (event.key === "ArrowRight" || (event.key === "PageDown" && scrollTop + clientHeight >= scrollHeight - 1)) { event.preventDefault(); go(index + 1); }
      // A focused button keeps Space to itself.
      if (whole && item && event.key === " " && !document.activeElement?.matches("button")) { event.preventDefault(); if (!event.repeat) toggle(); }
      if (event.key !== "Tab") return;
      event.preventDefault();
      const buttons = [...dialog.current!.querySelectorAll<HTMLButtonElement>("button:enabled")].filter(button => button.offsetParent);
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons.at(event.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % buttons.length)?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Moved out of the panel, whose styles would otherwise confine a fixed layer.
  return createPortal(<div className={whole ? "qr-overlay board board-whole" : "qr-overlay board"} role="dialog" aria-modal="true" aria-label={whole ? p.boardRun : p.boardOpen} tabIndex={-1} ref={dialog}>
    <div className="board-bar">
      <b>{[variant, item && p.question(item.number)].filter(Boolean).join(" · ")}</b>{item && <span>{whole ? p.boardPosition(index + 1, items.length) : `${index + 1} / ${items.length}`}</span>}
      <span className="row" style={{ marginLeft: "auto" }}>
        {document.fullscreenEnabled && <button type="button" className="btn board-full" onClick={() => { dialog.current?.focus(); void dialog.current?.requestFullscreen().catch(() => undefined); }}>{p.qrFullscreen}</button>}
        <button type="button" className="btn" onClick={onClose}>{p.qrClose}</button>
      </span>
    </div>
    <div className="board-body" aria-live="polite">
      {item ? <>
        {"percent" in item && <p className="muted">{item.changed ? p.boardChanged : item.percent === null ? p.boardUnscored : p.itemSolved(item.percent, item.graded)}{item.example && ` · ${p.boardExample}`}</p>}
        <h2><MathText text={item.question.question} /></h2>
        {whole && item.question.type === "multiple_select" && <p className="muted">{t.student.selectAllHint}</p>}
        <Choices question={item.question} shown={shown} mark={p.correct} />
        {shown && item.question.explanation && <div className="board-answer"><b className="board-mark">{p.explanation}</b><p><MathText text={item.question.explanation} /></p></div>}
      </> : <>
        <h2>{p.boardDone}</h2>
        <div className="board-done"><button type="button" className="btn primary" onClick={onClose}>{p.boardLeave}</button><button type="button" className="btn" onClick={() => { setIndex(0); setOpened([]); }}>{p.boardAgain}</button></div>
      </>}
    </div>
    {/* After a click, unlike a key press, Space must show the answer and not press the same button again. */}
    <div className="board-bar board-nav" onClick={event => { if (whole && event.detail > 0) dialog.current?.focus(); }}>
      <button type="button" className="btn" disabled={index === 0} onClick={() => go(index - 1)}>{t.common.back}</button>
      {item && <button type="button" className="btn primary" onClick={toggle}>{shown ? t.student.reviewHide : t.student.reviewShow}</button>}
      <button type="button" className="btn" disabled={index === last} onClick={() => go(index + 1)}>{t.common.next}</button>
    </div>
  </div>, document.body);
}

/** What students choose from. Lists that hold the answer in their order come shuffled until it is shown. */
function Choices({ question: q, shown, mark }: { question: BoardItem["question"]; shown: boolean; mark: string }) {
  if (q.options) return <ol className="board-list" type="A">{q.options.map(option => {
    const right = shown && (q.type === "multiple_select" ? q.correct_answers || [] : [q.correct_answer]).some(answer => normalized(answer) === normalized(option));
    return <li key={option} className={right ? "board-right" : ""}><MathText text={option} />{right && <b className="board-mark">{mark}</b>}</li>;
  })}</ol>;
  const pairs = q.type === "matching" && q.pairs || [];
  const items = q.type === "ordering" && q.items || [];
  if (shown && (pairs.length || items.length)) return <><b className="board-mark">{mark}</b><ol className="board-list">{[...pairs.map(pair => `${pair.left} — ${pair.right}`), ...items].map(line => <li key={line} className="board-right"><MathText text={line} /></li>)}</ol></>;
  if (shown) return <div className="board-answer"><b className="board-mark">{mark}</b><p><MathText text={correctText(q)} /></p></div>;
  const columns = [pairs.map(pair => pair.left), scrambledOrder(pairs.map(pair => pair.right), q.id), scrambledOrder(items, q.id)].filter(column => column.length);
  return <div className="board-columns">{columns.map((column, i) => <ol className="board-list" type={pairs.length && !i ? "1" : "A"} key={i}>{column.map(item => <li key={item}><MathText text={item} /></li>)}</ol>)}</div>;
}
