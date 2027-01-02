import { useEffect, useRef, useState } from "react";
import { MathText } from "../../math-text";
import { useT } from "../../i18n-provider";
import { cardOptions, gradeCard, hardRound, startRound, type RevisionCard } from "@/lib/revision-cards";

/** One card at a time: the question, then its answer, then the student's own verdict. Nothing is graded or sent. */
export function Deck({ cards, known, onMark }: { cards: RevisionCard[]; known: ReadonlySet<string>; onMark: (ids: string[], knows: boolean) => void }) {
  const t = useT();
  const r = t.revision, st = t.student;
  const [round, setRound] = useState(() => startRound(cards, known));
  const [open, setOpen] = useState(false);
  // Focus follows the student's own steps and is left alone when the cards first appear.
  const moved = useRef(false);
  const target = useRef<HTMLDivElement & HTMLHeadingElement>(null);
  useEffect(() => { if (moved.current) target.current?.focus(); }, [round, open]);
  const go = (next: typeof round) => { moved.current = true; setRound(next); setOpen(false); };
  const card = cards.find(({ id }) => id === round.queue[0]);
  const grade = (knows: boolean) => { if (card) { onMark([card.id], knows); go(gradeCard(round, knows)); } };
  const progress = <p className="revision-left" role="status">{r.left(round.queue.length, round.total)}</p>;
  const startOver = cards.some(({ id }) => known.has(id)) && <button type="button" className="btn ghost" onClick={() => {
    if (!window.confirm(r.confirmStartOver)) return;
    onMark(cards.map(({ id }) => id), false); go(startRound(cards, new Set()));
  }}>{r.startOver}</button>;
  if (!card) return <>{progress}<section className="panel stack">
    <h2 ref={target} tabIndex={-1}>{r.doneTitle}</h2>
    {round.hard.length > 0 && <><p>{r.doneHard(round.hard.length)}</p><button type="button" className="btn primary" onClick={() => go(hardRound(round))}>{r.repeatHard}</button></>}
  </section>{startOver}</>;
  const { item, test, mistake } = card;
  const options = cardOptions(item);
  return <>{progress}<article className="panel stack">
    <div className="row"><span className="eyebrow">{test.title}</span>{mistake && <span className="pill">{r.mistake}</span>}</div>
    <h2 className="question-title" ref={open ? undefined : target} tabIndex={-1}><MathText text={item.question} /></h2>
    {options.map((list, i) => <ul key={i}>{list.map((option, n) => <li key={n}><MathText text={option} /></li>)}</ul>)}
    {!open && !item.typed && !options.length && <p className="muted small">{r.hadOptions}</p>}
    {open ? <>
      <div className="review-item" ref={target} tabIndex={-1}>
        {item.correct && <p><span className="muted">{st.reviewCorrect}: </span><b><MathText text={item.correct} /></b></p>}
        <p><span className="muted">{st.reviewYour}: </span>{!item.given ? <i className="muted">{st.reviewNoAnswer}</i> : item.typed ? item.given : <MathText text={item.given} />}</p>
        {item.explanation && <p><MathText text={item.explanation} /></p>}
      </div>
      <div className="revision-verdict"><button type="button" className="btn" onClick={() => grade(false)}>{r.again}</button><button type="button" className="btn primary" onClick={() => grade(true)}>{r.know}</button></div>
    </> : <button type="button" className="btn primary" onClick={() => { moved.current = true; setOpen(true); }}>{st.reviewShow}</button>}
  </article>{startOver}</>;
}
