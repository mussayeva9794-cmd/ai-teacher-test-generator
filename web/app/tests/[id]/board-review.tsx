"use client";

import { useEffect, useRef, useState, type MouseEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { correctText } from "@/lib/answer-format";
import type { AnswerSplit, BoardItem, BoardQuestion } from "@/lib/board-review";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { normalized } from "@/lib/scoring";
import { scrambledOrder } from "@/lib/scramble";
import type { Team } from "@/lib/team-game";
import { MathText } from "../../math-text";
import { TeamResult, TeamScores, TeamSetup } from "./team-game";

// wording: what the board and its way out are called when it is not opened from a test.
type Props = { t: Dictionary; variant: string; wording?: { title: string; leave: string }; opener: RefObject<HTMLButtonElement | null>; onClose: () => void } & ({ items: BoardItem[]; whole?: false } | { items: BoardQuestion[]; whole: true });

/** Questions one at a time for the classroom projector: those the class got wrong, or the whole test before anyone has taken it. Never shows students. */
export function BoardReview({ t, variant, wording, opener, onClose, ...given }: Props) {
  const p = t.testPage;
  const [index, setIndex] = useState(0);
  const [{ items, whole }] = useState(given); // a question replaced meanwhile must not come with its answer open
  const [opened, setOpened] = useState<number[]>([]);
  const dialog = useRef<HTMLDivElement>(null);
  const shown = opened.includes(index);
  const [teams, setTeams] = useState<Team[] | null>(null); // a competition is on
  const [setup, setSetup] = useState(false);
  const [left, setLeft] = useState(0); // a game may end before the last question: Back returns to where it was
  const item = items[setup ? -1 : index]; // none on the last screen of a whole test and while choosing teams
  const last = whole ? items.length : items.length - 1;
  // Coming back in a whole test finds the answers already discussed still open.
  const go = (next: number) => { if (next >= 0 && next <= last) { if (item) setLeft(index); setIndex(next); if (!whole) setOpened([]); } };
  const back = () => go(item ? index - 1 : left);
  const atRisk = Boolean(item && teams?.some(team => team.score));
  const close = () => { if (!atRisk || window.confirm(p.teamsLeave)) onClose(); };
  const toggle = () => setOpened(shown ? opened.filter(at => at !== index) : [...opened, index]);

  // Focus returns only once the layer is gone: leaving full screen would drop it.
  useEffect(() => () => opener.current?.focus(), [opener]);
  // From the last to the first: every right answer when they fit on the screen, otherwise from the first one down.
  useEffect(() => {
    // The score header differs in height with the teams and the screen; in a low window its top part is scrolled away.
    const header = teams && dialog.current!.querySelector<HTMLElement>(".board-bar");
    if (header) dialog.current!.style.scrollPaddingTop = `${header.offsetHeight + parseFloat(getComputedStyle(header).top) + 12}px`;
    if (shown) [...dialog.current!.querySelectorAll(".board-right, .board-answer")].reverse().forEach(part => part.scrollIntoView({ block: "nearest" }));
    // How the class answered is there to be compared: when the options, better still with the question, fit between the bars, nothing of them stays behind one.
    // On a phone that would leave no sign of the explanation below.
    const list = shown && window.matchMedia("(min-width: 900px)").matches && dialog.current!.querySelector(".board-counted")?.getBoundingClientRect();
    if (!list) return;
    const top = dialog.current!.querySelector(".board-bar")!.getBoundingClientRect().bottom + 6, bottom = dialog.current!.querySelector(".board-nav")!.getBoundingClientRect().top - 6;
    const start = [dialog.current!.querySelector("h2")!.getBoundingClientRect().top, list.top].find(from => list.bottom - from <= bottom - top);
    if (start !== undefined) dialog.current!.scrollBy(0, Math.min(start - top, 0) || Math.max(list.bottom - bottom, 0));
  }, [shown]);
  // After the effect above: a question whose answer is already open starts from its wording too.
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    // On opening, and when the button just pressed is gone or became disabled at either end.
    if (!dialog.current?.contains(document.activeElement) || document.activeElement?.matches(":disabled")) dialog.current?.focus();
  }, [index, setup]);
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "Escape") return setup ? setSetup(false) : close();
      // Keys pressed on the score buttons or in a team name belong to them; a held Enter adds one point, not a dozen.
      const own = setup || document.activeElement?.closest("[data-team-keys]");
      if (own && event.repeat && event.key === "Enter") event.preventDefault();
      if (setup ? event.key !== "Tab" : own && event.key.startsWith("Arrow")) return;
      // Presentation clickers send PageUp and PageDown; a long question scrolls to its edge first.
      const { scrollTop, clientHeight, scrollHeight } = dialog.current!;
      if (event.key === "ArrowLeft" || (event.key === "PageUp" && scrollTop <= 0)) { event.preventDefault(); back(); }
      if (event.key === "ArrowRight" || (event.key === "PageDown" && scrollTop + clientHeight >= scrollHeight - 1)) { event.preventDefault(); go(index + 1); }
      // A focused button keeps Space to itself.
      if (whole && item && event.key === " " && !document.activeElement?.matches("button")) { event.preventDefault(); if (!event.repeat) toggle(); }
      if (event.key !== "Tab") return;
      event.preventDefault();
      const buttons = [...dialog.current!.querySelectorAll<HTMLElement>("button:enabled, input")].filter(button => button.offsetParent);
      const at = buttons.indexOf(document.activeElement as HTMLElement);
      buttons.at(event.shiftKey ? Math.max(at, 0) - 1 : (at + 1) % buttons.length)?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // After a click, unlike a key press, Space must show the answer and not press the same button again.
  const refocus = (event: MouseEvent) => { if (whole && event.detail > 0) dialog.current?.focus(); };

  // Moved out of the panel, whose styles would otherwise confine a fixed layer.
  return createPortal(<div className={whole ? "qr-overlay board board-whole" : "qr-overlay board"} role="dialog" aria-modal="true" aria-label={wording?.title ?? (whole ? p.boardRun : p.boardOpen)} tabIndex={-1} ref={dialog}>
    <div className="board-bar">
      <b>{[variant, item && p.question(item.number)].filter(Boolean).join(" · ")}</b>{item && <span>{whole ? p.boardPosition(index + 1, items.length) : `${index + 1} / ${items.length}`}</span>}
      <span className="row board-tools" style={{ marginLeft: "auto" }}>
        {whole && item && <button type="button" className="btn" data-team-keys onClick={() => teams ? go(last) : setSetup(true)}>{teams ? p.teamsFinish : p.teamsPlay}</button>}
        {document.fullscreenEnabled && <button type="button" className="btn board-full" onClick={() => { dialog.current?.focus(); void dialog.current?.requestFullscreen().catch(() => undefined); }}>{p.qrFullscreen}</button>}
        <button type="button" className="btn" onClick={close}>{p.qrClose}</button>
      </span>
      {item && teams && <TeamScores p={p} teams={teams} onChange={setTeams} onClick={refocus} />}
    </div>
    <div className="board-body" aria-live="polite">
      {setup ? <TeamSetup p={p} onStart={started => { setTeams(started); setSetup(false); }} onCancel={() => setSetup(false)} /> : item ? <>
        {"percent" in item && <p className="muted">{item.changed ? p.boardChanged : item.percent === null ? p.boardUnscored : p.itemSolved(item.percent, item.graded)}{item.example && ` · ${p.boardExample}`}</p>}
        {item.topic && <p className="muted">{item.topic}</p>}
        <h2><MathText text={item.question.question} /></h2>
        {whole && item.question.type === "multiple_select" && <p className="muted">{t.student.selectAllHint}</p>}
        <Choices question={item.question} shown={shown} p={p} split={"split" in item ? item.split : undefined} />
        {shown && item.question.explanation && <div className="board-answer"><b className="board-mark">{p.explanation}</b><p><MathText text={item.question.explanation} /></p></div>}
      </> : <>
        {teams ? <TeamResult p={p} teams={teams} /> : <h2>{p.boardDone}</h2>}
        <div className="board-done"><button type="button" className="btn primary" onClick={onClose}>{wording?.leave ?? p.boardLeave}</button><button type="button" className="btn" onClick={() => { setIndex(0); setOpened([]); setTeams(teams && teams.map(team => ({ ...team, score: 0 }))); }}>{teams ? p.teamsAgain : p.boardAgain}</button></div>
      </>}
    </div>
    {!setup && <div className="board-bar board-nav" onClick={refocus}>
      <button type="button" className="btn" disabled={index === 0} onClick={back}>{t.common.back}</button>
      {item && <button type="button" className="btn primary" onClick={toggle}>{shown ? t.student.reviewHide : t.student.reviewShow}</button>}
      <button type="button" className="btn" disabled={index === last} onClick={() => go(index + 1)}>{t.common.next}</button>
    </div>}
  </div>, document.body);
}

/** What students choose from; once the answer is shown, also how many chose each option. Lists that hold the answer in their order come shuffled until then. */
function Choices({ question: q, shown, p, split }: { question: BoardItem["question"]; shown: boolean; p: Dictionary["testPage"]; split?: AnswerSplit }) {
  const mark = p.correct;
  if (q.options) return <><ol className={shown && split ? "board-list board-counted" : "board-list"} type="A">{q.options.map((option, i) => {
    const right = shown && (q.type === "multiple_select" ? q.correct_answers || [] : [q.correct_answer]).some(answer => normalized(answer) === normalized(option));
    const text = <MathText text={option} />, badge = right && <b className="board-mark">{mark}</b>;
    return <li key={option} className={right ? "board-right" : ""}>{!shown || !split ? <>{text}{badge}</> : <div className={option.includes("$") ? "board-option board-formula" : "board-option"}><div>{text}</div>{badge}
      <div className="board-split"><span>{p.boardPicked(split.options[i].count, split.of, split.options[i].percent)}</span><div className="item-bar" aria-hidden="true"><span style={{ width: `${split.options[i].percent}%` }} /></div></div></div>}</li>;
  })}</ol>
    {shown && split && (split.unanswered > 0 || q.type === "multiple_select") && <p className="board-split-note">
      {[split.unanswered > 0 && p.itemUnanswered(split.unanswered), q.type === "multiple_select" && p.boardPickedMany].filter(Boolean).join(" · ")}</p>}</>;
  const pairs = q.type === "matching" && q.pairs || [];
  const items = q.type === "ordering" && q.items || [];
  if (shown && (pairs.length || items.length)) return <><b className="board-mark">{mark}</b><ol className="board-list">{[...pairs.map(pair => `${pair.left} — ${pair.right}`), ...items].map(line => <li key={line} className="board-right"><MathText text={line} /></li>)}</ol></>;
  if (shown) return <div className="board-answer"><b className="board-mark">{mark}</b><p><MathText text={correctText(q)} /></p></div>;
  const columns = [pairs.map(pair => pair.left), scrambledOrder(pairs.map(pair => pair.right), q.id), scrambledOrder(items, q.id)].filter(column => column.length);
  return <div className="board-columns">{columns.map((column, i) => <ol className="board-list" type={pairs.length && !i ? "1" : "A"} key={i}>{column.map(item => <li key={item}><MathText text={item} /></li>)}</ol>)}</div>;
}
