"use client";

import { useId, useRef, useState } from "react";
import { parsePastedQuestions, type PasteResult } from "@/lib/paste-questions";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { MathText } from "../../math-text";

/** Ready questions pasted from Word, checked as the teacher types and added to the open variant. */
export function PasteQuestions({ t, text, onText, room, disabled, onAdd }: { t: Dictionary; text: string; onText: (text: string) => void; room: number; disabled: boolean; onAdd: (result: PasteResult) => void }) {
  const p = t.paste, id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const { questions, skipped } = parsePastedQuestions(open ? text : "", room);
  function add() {
    onAdd({ questions, skipped });
    if (!skipped.length) setOpen(false);
    // Back to the text left to fix, below the sticky bar that now holds the message.
    else requestAnimationFrame(() => { field.current?.focus({ preventScroll: true }); field.current?.scrollIntoView({ block: "end" }); });
  }
  return <div className="panel stack paste-questions">
    <button type="button" className="btn" style={{ justifySelf: "start" }} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{p.open}</button>
    <div id={id} hidden={!open}>{open && <div className="stack">
      <p id={`${id}-lead`}>{p.lead}</p>
      <pre className="notice small">{p.example}</pre>
      <label className="field">{p.field}<textarea ref={field} autoFocus rows={10} aria-describedby={`${id}-lead`} value={text} onChange={event => onText(event.target.value)} /></label>
      <p role="status"><b>{text.trim() && p.found(questions.length, skipped.length)}</b></p>
      {skipped.length > 0 && <ul className="error">{skipped.map(({ block, text: part, problem }) => <li key={block}><b>{part.trim().split("\n")[0].replace(/^(.{60}).+/, "$1…")}</b><br />{problem in p.reasons ? p.reasons[problem as keyof typeof p.reasons] : t.testPage.problems[problem as keyof typeof t.testPage.problems]}</li>)}</ul>}
      {questions.length > 0 && <ol>{questions.map((question, i) => <li key={i}><MathText text={question.question} />
        <ul className="small">{question.options!.map(option => (question.correct_answers ?? [question.correct_answer]).includes(option)
          ? <li key={option}><b><MathText text={option} /></b> <span className="pill">{t.testPage.correct}</span></li>
          : <li key={option}><MathText text={option} /></li>)}</ul>
      </li>)}</ol>}
      <button type="button" className="btn primary" style={{ justifySelf: "start" }} disabled={disabled || !questions.length} onClick={add}>{p.add(questions.length)}</button>
    </div>}</div>
  </div>;
}
