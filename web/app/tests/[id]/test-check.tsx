"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { canCheck, checkTest, type Finding } from "@/lib/test-check";
import type { Question } from "@/lib/types";

// More buttons would hide the next remark; once these questions are fixed, the others take their place.
const SHOWN = 12;

/** Advice on the open variant, worked out again after every edit. It never stops the teacher. */
export function TestCheck({ t, questions, variant, disabled, onFixLetters }: { t: Dictionary; questions: Question[]; variant: string; disabled: boolean; onFixLetters: () => void }) {
  const c = t.check, id = useId();
  const [open, setOpen] = useState(false);
  // The variant it was opened for: there the check stays after the last letter is corrected.
  const [kept, setKept] = useState("");
  const toggle = useRef<HTMLButtonElement>(null);
  const { findings, skipped } = useMemo(() => open ? checkTest(questions) : { findings: [], skipped: [] }, [open, questions]);
  if (kept !== variant && !canCheck(questions)) return null;
  const text = ({ kind, numbers: { length: n }, total, place = 0 }: Finding) =>
    kind === "same" || kind === "conflict" || kind === "letters" ? c[kind] : kind === "position" ? c.position(place + 1, n, total) : c[kind](n, total);
  function goTo(number: number) {
    const card = document.getElementById(`question-${questions[number - 1].id}`);
    if (!card) return;
    // Only for this visit: otherwise every click on its margin would draw the ring.
    card.tabIndex = -1;
    card.addEventListener("blur", () => card.removeAttribute("tabindex"), { once: true });
    card.focus({ preventScroll: true });
    // Right below the sticky bar, whatever its height.
    card.style.scrollMarginTop = `${(document.querySelector<HTMLElement>(".save-bar")?.offsetHeight ?? 0) + 24}px`;
    card.scrollIntoView({ block: "start" });
  }
  return <div className="test-check">
    <div className="row review-actions"><p className="muted small" id={`${id}-lead`}>{c.lead}</p><button type="button" className="btn" ref={toggle} aria-expanded={open} aria-controls={id} aria-describedby={`${id}-lead`} onClick={() => { setOpen(!open); setKept(variant); }}>{c.open}</button></div>
    <div id={id} hidden={!open}>{open && <div className="stack" style={{ marginTop: 16 }}>
      {/* When every question was left out, only the letters are called clear. */}
      <p role="status"><b>{findings.length ? c.found(findings.length, variant) : c[skipped.length < questions.length ? "clear" : "clearLetters"](variant)}</b></p>
      {findings.length > 0 && <ul className="test-check-list">{findings.map(finding => <li key={`${finding.kind}-${finding.numbers[0]}`}>
        <p>{text(finding)}</p>
        {finding.letters && <>
          {finding.letters.short.length > 0 && <p><b>{c.lettersShort(finding.letters.short.join(", "), finding.letters.short.length > 1)}</b></p>}
          {finding.letters.dictation.length > 0 && <p><b>{c.lettersDictation(finding.letters.dictation.join(", "), finding.letters.dictation.length > 1)}</b></p>}
          <p className="test-check-words">{finding.letters.words.slice(0, SHOWN).map(({ number, word }) => c.letterWord(number, word)).join("; ")}{finding.letters.words.length > SHOWN && ` ${c.more(finding.letters.words.length - SHOWN)}`}</p>
        </>}
        <div className="test-check-jump small"><span className="muted">{c.goTo}</span>
          {finding.numbers.slice(0, SHOWN).map(number => <button type="button" className="btn" key={number} aria-label={`${c.goTo} ${number}`} onClick={() => goTo(number)}>{number}</button>)}
          {finding.numbers.length > SHOWN && <span className="muted">{c.more(finding.numbers.length - SHOWN)}</span>}</div>
        {/* The button goes away with the remark; the focus stays in the check. */}
        {finding.letters && <div className="row review-actions"><p className="muted small">{c.fixLettersNote}</p><button type="button" className="btn" disabled={disabled} onClick={() => { onFixLetters(); setKept(variant); toggle.current?.focus({ preventScroll: true }); }}>{c.fixLetters}</button></div>}
      </li>)}</ul>}
      {skipped.length > 0 && <p className="muted small">{c.skipped(skipped.join(", "), skipped.length > 1)}</p>}
      <p className="muted small">{c.note}</p>
    </div>}</div>
  </div>;
}
