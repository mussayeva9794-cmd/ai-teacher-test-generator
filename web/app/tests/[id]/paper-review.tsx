"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BoardItem } from "@/lib/board-review";
import { variantLabel } from "@/lib/labels";
import type { QuestionRef } from "@/lib/mistakes-test";
import { hardestRows, isOutdated, MAX_STUDENTS, noTally, paperBoard, paperMistakes, paperRows, paperTopics, readTally, solvedPercent, wholeNumber, writeTally, type PaperRow, type PaperTally } from "@/lib/paper-review";
import type { TestRow } from "@/lib/types";
import { usePaper } from "../../classes/class-progress";
import { useI18n } from "../../i18n-provider";
import { MathText } from "../../math-text";
import { BoardReview } from "./board-review";
import { MistakesPicker } from "./class-analytics";

/** For a test written on paper: how many students got each question wrong, and what to go over. `alone`: nobody has taken the test online. */
export function PaperReview({ testId, test, alone, busy, onMistakesTest }: { testId: string; test: Pick<TestRow, "title" | "variants">; alone: boolean; busy: boolean; onMistakesTest: (questions: QuestionRef[]) => void }) {
  const { t, date } = useI18n();
  const w = t.paper, p = t.testPage;
  const [open, setOpen] = useState(false);
  const [tallies, setTallies] = useState<Record<string, PaperTally>>(() => Object.fromEntries(Object.keys(test.variants).map(name => [name, readTally(testId, name)])));
  const [unkept, setUnkept] = useState(false);
  const [changed, setChanged] = useState<string[]>([]); // variants whose outdated counts were dropped while the page is open
  const [onBoard, setOnBoard] = useState<BoardItem[] | null>(null);
  const [count, setCount] = useState(10);
  const [said, setSaid] = useState("");
  const panel = useRef<HTMLElement>(null);
  const studentsInput = useRef<HTMLInputElement>(null);
  const boardButton = useRef<HTMLButtonElement>(null);
  const { printing, print } = usePaper<"analysis">();
  const sheets = Object.entries(test.variants).map(([name, variant]) => ({ name, tally: tallies[name] ?? noTally, rows: paperRows(name, variant, tallies[name] ?? noTally) })).filter(({ rows }) => rows.length);
  const [chosen, setChosen] = useState(() => sheets.find(({ tally }) => tally.students)?.name);
  // The print page links here. The hash works once: without it a reload or a return to the tab stays where it was.
  useEffect(() => { if (window.location.hash === "#paper") { setOpen(true); panel.current?.scrollIntoView(); window.history.replaceState(null, "", window.location.pathname + window.location.search); } }, []);
  const sheet = sheets.find(({ name }) => name === chosen) ?? sheets[0];
  if (!sheet) return null;

  const { name, tally, rows } = sheet;
  const many = sheets.length > 1;
  const entered = sheets.filter(item => item.tally.students), all = entered.flatMap(item => item.rows);
  const outdated = isOutdated(rows, tally);
  const mistakes = paperMistakes(all), { topics, unlabelled } = paperTopics(all);
  function keep(next: PaperTally) {
    setTallies({ ...tallies, [name]: next });
    setUnkept(!writeTally(testId, name, next));
    setChanged(next === noTally ? changed.filter(item => item !== name) : outdated ? [...changed, name] : changed);
  }
  const solved = (row: PaperRow) => w.solved(row.students - row.wrong, row.students, solvedPercent(row));
  function setWrong(row: PaperRow, count: number) {
    const wrong = Math.max(0, Math.min(count, row.students));
    keep({ ...tally, wrong: { ...Object.fromEntries(rows.map(({ key }) => [key, tally.wrong[key] ?? 0])), [row.key]: wrong } });
    setSaid(`${p.question(row.number)}: ${solved({ ...row, wrong })}`);
  }
  const hardest = (of: PaperRow[]) => hardestRows(of).length ? <div>{hardestRows(of).map(row => <div className="item-stat" key={row.key}>
    <b>{p.question(row.number)}</b>
    <div className="paper-text"><MathText text={row.question.question} /></div>
    <div className="item-bar" aria-hidden="true"><span style={{ width: `${solvedPercent(row)}%` }} /></div>
    <p className="muted small">{solved(row)}</p>
  </div>)}</div> : <p>{w.none}</p>;
  const weak = mistakes.length > 0 && topics.length > 0 && <div className="mark-list"><h3>{w.topics(entered.length > 1)}</h3>
    <ol>{topics.map(topic => <li key={topic.name}><span>{topic.name}</span><b>{topic.percent}%</b></li>)}</ol>
    {unlabelled && <p className="muted small">{p.topicsUnlabelled}</p>}</div>;

  return <section className="panel stack paper-review" ref={panel}>
    {alone && <h3>{w.ask}</h3>}
    {(alone || open) && <p className="muted small">{w.lead}</p>}
    <div><button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{w.title}</button></div>
    {open && <>
      {many && <div className="tabs">{sheets.map(item => <button type="button" key={item.name} className={item.name === name ? "active" : ""} aria-pressed={item.name === name} onClick={() => { setChosen(item.name); setSaid(""); }}>{variantLabel(item.name, t)}</button>)}</div>}
      <label className="field">{w.students(many)}<input ref={studentsInput} inputMode="numeric" autoComplete="off" value={tally.students || ""} onChange={event => keep({ ...tally, students: wholeNumber(event.target.value, MAX_STUDENTS) })} /></label>
      {unkept && <p className="notice small" role="status">{w.unkept}</p>}
      {(outdated || changed.includes(name)) && <p className="notice small" role="status">{w.changed}</p>}
      <p className="sr-only" role="status">{said}</p>
      {tally.students > 0 && <div className="grid cols-2">
        <div><h3>{w.wrong}</h3>
          {rows.map(row => <div className="item-stat paper-row" role="group" aria-label={p.question(row.number)} key={row.key}>
            <div><b>{p.question(row.number)}</b><div className="paper-text paper-short"><MathText text={row.question.question} /></div>{row.question.skill_tag && <p className="muted small">{row.question.skill_tag}</p>}</div>
            <p className="small">{solved(row)}</p>
            <div className="paper-count">
              {/* Not disabled at the ends: a disabled button would drop the keyboard focus. */}
              <button type="button" className="btn" aria-label={w.minus(row.number)} aria-disabled={row.wrong === 0} onClick={() => setWrong(row, row.wrong - 1)}><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8" /></svg></button>
              <input inputMode="numeric" autoComplete="off" aria-label={w.count(row.number)} value={row.wrong} onFocus={event => event.target.select()} onChange={event => setWrong(row, wholeNumber(event.target.value, row.students))} />
              <button type="button" className="btn" aria-label={w.plus(row.number)} aria-disabled={row.wrong === row.students} onClick={() => setWrong(row, row.wrong + 1)}><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 5h8M5 1v8" /></svg></button>
            </div>
          </div>)}
        </div>
        <div className="stack paper-result">
          <div><h3>{w.hardest}</h3>{hardest(rows)}</div>
          {weak}
          <div className="row progress-actions">
            {hardestRows(rows).length > 0 && <button type="button" className="btn primary" ref={boardButton} onClick={() => setOnBoard(paperBoard(rows))}>{p.boardOpen}</button>}
            <button type="button" className="btn" onClick={() => print("analysis")}>{w.print}</button>
            <button type="button" className="btn" onClick={() => { if (window.confirm(w.clearConfirm)) { keep(noTally); studentsInput.current?.focus(); } }}>{w.clear}</button>
          </div>
          {mistakes.length > 0 && <MistakesPicker p={p} mistakes={mistakes} count={count} onCount={setCount} pooled={entered.length > 1} busy={busy} onCreate={onMistakesTest} />}
        </div>
      </div>}
    </>}
    {onBoard && <BoardReview t={t} items={onBoard} variant={many ? variantLabel(name, t) : ""} opener={boardButton} onClose={() => setOnBoard(null)} />}
    {printing && createPortal(<div className="progress-paper paper-review">
      <p className="paper-title"><b>{test.title}</b> · {w.title} · {date(new Date())}</p>
      {weak}
      {entered.map(item => <div key={item.name}><h3>{many && `${variantLabel(item.name, t)}. `}{w.hardest}</h3>{hardest(item.rows)}</div>)}
    </div>, document.body)}
  </section>;
}
