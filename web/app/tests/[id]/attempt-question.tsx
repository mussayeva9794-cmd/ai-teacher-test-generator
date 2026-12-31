"use client";

import type { ReactNode } from "react";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import type { JournalRow } from "@/lib/journal";
import type { Question } from "@/lib/types";
import { MathText } from "../../math-text";

type StoredRow = { id: string; score: number | null; skill_tag: string };

/** One question of a student's work: what was asked, what the student answered and what was right. */
export function AttemptQuestion({ t, row, question, verdict, seconds, written, children }: {
  t: Dictionary; row: JournalRow<StoredRow>; question?: Question; verdict: string; seconds?: number; written?: ReactNode; children?: ReactNode;
}) {
  const p = t.testPage;
  const { stored, number, text, changed, given, correct, score } = row;
  const kind = score === null ? "pending" : score >= 1 ? "right" : score > 0 ? "partly" : "wrong";
  const answer = p.answer(given || p.noAnswer);
  return <div className={`list-item journal-question review-${kind}`}>
    <div><b>{number === null ? p.journalRemoved : p.question(number)}</b> · {stored.skill_tag || p.noSkill} · <span className="review-verdict">{verdict}</span>{seconds !== undefined && <span className="muted small">{p.secondsOnQuestion(seconds)}</span>}</div>
    {text && <p><MathText text={text} /></p>}
    {changed && <p className="muted small">{p.journalChanged}</p>}
    {written ?? <>
      {/* Dollar signs typed by a student are not a formula. */}
      <p className="small">{question?.options || question?.pairs || question?.items ? <MathText text={answer} /> : answer}</p>
      {correct && <p className="small"><b>{question?.type === "problem" ? t.math.rightAnswer(correct) : <MathText text={`${p.correct}: ${correct}`} />}</b></p>}
    </>}
    {children}
  </div>;
}
