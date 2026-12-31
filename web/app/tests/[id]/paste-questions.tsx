"use client";

import { useId, useRef, useState } from "react";
import { parsePastedQuestions, type PasteResult } from "@/lib/paste-questions";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { normalized } from "@/lib/scoring";
import type { Question } from "@/lib/types";
import { MathText } from "../../math-text";

/** Ready questions pasted from Word, checked as the teacher types and added to the open variant. */
export function PasteQuestions({ t, text, onText, room, disabled, onAdd }: { t: Dictionary; text: string; onText: (text: string) => void; room: number; disabled: boolean; onAdd: (result: PasteResult) => void }) {
  const p = t.paste, id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const result = parsePastedQuestions(open ? text : "", room), { questions, skipped } = result;
  function add() {
    onAdd(result);
    if (!skipped.length) setOpen(false);
    // Back to the text left to fix, below the sticky bar that now holds the message.
    else requestAnimationFrame(() => { field.current?.focus({ preventScroll: true }); field.current?.scrollIntoView({ block: "end" }); });
  }
  return <div className="panel stack paste-questions">
    <button type="button" className="btn" style={{ justifySelf: "start" }} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{p.open}</button>
    <div id={id} hidden={!open}>{open && <div className="stack">
      <PasteFields t={t} text={text} onText={onText} result={result} field={field} autoFocus />
      <button type="button" className="btn primary" style={{ justifySelf: "start" }} disabled={disabled || !questions.length} onClick={add}>{p.add(questions.length)}</button>
    </div>}</div>
  </div>;
}

/** The format, the text and what was read from it: the recognised questions and the reasons for the rest. */
export function PasteFields({ t, text, onText, result: { questions, skipped, extra }, field, autoFocus }: { t: Dictionary; text: string; onText: (text: string) => void; result: PasteResult; field?: React.Ref<HTMLTextAreaElement>; autoFocus?: boolean }) {
  const p = t.paste, id = useId();
  return <>
    <p id={`${id}-lead`}>{p.lead}</p>
    <pre className="notice small">{p.example}</pre>
    <label className="field">{p.field}<textarea ref={field} autoFocus={autoFocus} rows={10} aria-describedby={`${id}-lead`} value={text} onChange={event => onText(event.target.value)} /></label>
    <p role="status"><b>{text.trim() && [p.found(questions.length, skipped.length - extra), extra > 0 && p.extra(extra)].filter(Boolean).join(" ")}</b></p>
    {skipped.length > 0 && <ul className="error">{skipped.map(({ block, text: part, problem }) => <li key={block}><b>{part.trim().split("\n")[0].replace(/^(.{60}).+/, "$1…")}</b><br />{problem in p.reasons ? p.reasons[problem as keyof typeof p.reasons] : t.testPage.problems[problem as keyof typeof t.testPage.problems]}</li>)}</ul>}
    {questions.length > 0 && <ol>{questions.map((question, i) => <li key={i}><MathText text={question.question} />
      <OptionList question={question} t={t} />
    </li>)}</ol>}
  </>;
}

/** The options of a question with the right ones marked. */
export function OptionList({ question: q, t }: { question: Pick<Question, "options" | "type" | "correct_answer" | "correct_answers">; t: Dictionary }) {
  const right = (q.type === "multiple_select" ? q.correct_answers ?? [] : [q.correct_answer]).map(normalized);
  return <ul className="small">{q.options!.map(option => right.includes(normalized(option))
    ? <li key={option}><b><MathText text={option} /></b> <span className="pill">{t.testPage.correct}</span></li>
    : <li key={option}><MathText text={option} /></li>)}</ul>;
}
