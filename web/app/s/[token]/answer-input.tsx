"use client";

import { useRef } from "react";
import type { Question } from "@/lib/types";
import { MAX_WRITTEN_ANSWER_LENGTH } from "@/lib/dictation";
import { isWrittenType } from "@/lib/question-validation";
import { useT } from "../../i18n-provider";
import { MathField } from "../../math-field";
import { KazakhKeys } from "./kazakh-keys";

export type StudentQuestion = Omit<Question, "correct_answer" | "explanation" | "formula" | "variables"> & { match_options?: string[]; copy_text?: string };

const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu)?.length ?? 0;

type Props = {
  question: StudentQuestion;
  answer: unknown;
  number: number;
  /** The test is in Kazakh: typed answers get keys for the letters a Russian keyboard lacks. */
  kazakh?: boolean;
  /** The id of a hint shown next to the plain text field. */
  hintId?: string;
  onAnswer: (answer: unknown) => void;
};

/** The answer controls for one question; the page owns saving and timing. */
export function AnswerInput({ question: q, answer, number, kazakh, hintId, onAnswer }: Props) {
  const t = useT();
  const st = t.student;
  const field = useRef<HTMLTextAreaElement>(null);
  const keys = kazakh && <KazakhKeys field={field} />;
  if (q.type === "multiple_choice" || q.type === "true_false") {
    return <div className="stack" role="group" aria-label={st.answerTo(number)}>{q.options?.map((option, i) => <label className="option" key={i}><input type="radio" name={`q-${q.id}`} checked={answer === option} onChange={() => onAnswer(option)} />{option}</label>)}</div>;
  }
  if (q.type === "multiple_select") {
    const chosen = Array.isArray(answer) ? answer as string[] : [];
    const toggle = (option: string, on: boolean) => onAnswer(q.options!.filter(item => item === option ? on : chosen.includes(item)));
    return <div className="stack" role="group" aria-label={st.answerTo(number)}><p className="muted small" style={{ margin: 0 }}>{st.selectAllHint}</p>{q.options?.map((option, i) => <label className="option" key={i}><input type="checkbox" checked={chosen.includes(option)} onChange={e => toggle(option, e.target.checked)} />{option}</label>)}</div>;
  }
  if (q.type === "ordering") {
    // Until the student moves something the shown order is the starting order.
    const order = Array.isArray(answer) && answer.length === q.items?.length ? answer as string[] : q.items || [];
    const move = (from: number, to: number) => { const next = [...order]; [next[from], next[to]] = [next[to], next[from]]; onAnswer(next); };
    return <div className="stack" role="group" aria-label={st.answerTo(number)}><p className="muted small" style={{ margin: 0 }}>{st.orderHint}</p><ol className="order-list">{order.map((item, i) => <li key={item}><span>{item}</span><button type="button" className="btn ghost" aria-label={st.moveUp(item)} disabled={i === 0} onClick={() => move(i, i - 1)}>{st.up}</button><button type="button" className="btn ghost" aria-label={st.moveDown(item)} disabled={i === order.length - 1} onClick={() => move(i, i + 1)}>{st.down}</button></li>)}</ol></div>;
  }
  if (q.type === "matching") {
    const given = answer && typeof answer === "object" ? answer as Record<string, string> : {};
    const set = (left: string, right: string) => onAnswer({ ...given, [left]: right });
    const used = new Set(Object.values(given).filter(Boolean));
    return <div className="stack match-grid" role="group" aria-label={st.answerTo(number)}>{q.pairs?.map((pair, i) => <label className="match-row" key={i}><span className="match-left">{pair.left}</span><select value={given[pair.left] || ""} onChange={e => set(pair.left, e.target.value)}><option value="">{st.matchingChoose}</option>{(q.match_options || []).map(option => <option key={option} value={option}>{used.has(option) && given[pair.left] !== option ? `${option} ✓` : option}</option>)}</select></label>)}</div>;
  }
  if (q.type === "problem") {
    const m = t.math;
    if (q.answer_kind === "expression") {
      return <div className="stack"><p className="muted small" style={{ margin: 0 }}>{m.formulaFieldHint}</p><MathField label={m.mathFieldLabel} value={String(answer || "")} onChange={onAnswer} /></div>;
    }
    return <div className="stack"><p className="muted small" style={{ margin: 0 }}>{m.numberHint}</p>
      <label className="field problem-answer">{st.yourAnswer}{q.unit ? <span className="small muted"> ({m.unitIs(q.unit)})</span> : null}
        <input inputMode="decimal" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} maxLength={40} value={String(answer || "")}
          onChange={e => onAnswer(e.target.value)} onPaste={e => e.preventDefault()} /></label></div>;
  }
  if (isWrittenType(q.type)) {
    const text = String(answer || "");
    const w = t.written;
    // The keyboard must not fix spelling for the student, and nothing can be pasted in.
    return <div className="stack">
      {q.copy_text && <div className="panel soft"><div className="eyebrow">{w.copyText}</div><p className="copy-text">{q.copy_text}</p></div>}
      <p className="notice small" style={{ margin: 0 }}>{w.keyboardHint}</p>
      <label className="field">{w.typeHere}<textarea ref={field} className="written-answer" value={text} maxLength={MAX_WRITTEN_ANSWER_LENGTH} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        onChange={e => onAnswer(e.target.value)} onPaste={e => e.preventDefault()} onDrop={e => e.preventDefault()} /></label>
      {keys}
      {q.type === "essay" && <p className="muted small" style={{ margin: 0 }} aria-live="polite">{w.wordCount(wordCount(text))}{q.min_words ? ` · ${w.minWords(q.min_words)}` : ""}</p>}
      {q.type === "essay" && q.criteria?.length ? <details className="small"><summary>{w.criteriaTitle}</summary><ul>{q.criteria.map((item, i) => <li key={i}>{item.name} — {w.points(item.points)}</li>)}</ul></details> : null}
    </div>;
  }
  return <div className="stack"><label className="field">{st.yourAnswer}<textarea ref={field} aria-describedby={hintId} value={String(answer || "")} onChange={e => onAnswer(e.target.value)} placeholder={st.answerPlaceholder} /></label>{keys}</div>;
}
