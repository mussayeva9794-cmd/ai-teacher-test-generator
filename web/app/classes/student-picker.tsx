"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { bringBack, callNext, markAbsent, nextRound, readRound, resumeRound, saveRound, startRound, syncRound, type Round } from "@/lib/student-picker";
import { useT } from "../i18n-provider";

export type Student = { id: string; label: string };

/** Chooses who answers in the lesson. The round stays here, so closing the screen does not lose it. */
export function StudentPicker({ classId, className, students }: { classId: string; className: string; students: Student[] }) {
  const p = useT().classes.picker;
  const [round, setRound] = useState<Round | null>(null);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const ids = students.map(student => student.id);

  useEffect(() => { setRound(current => current && syncRound(current, ids)); }, [ids.join()]);
  useEffect(() => { if (round) saveRound(classId, round); }, [classId, round]);

  return <div>
    <button ref={opener} type="button" className="btn" onClick={() => { setRound(resumeRound(round ?? readRound(classId), ids)); setOpen(true); }}>{p.open}</button>
    {open && round && <PickerScreen className={className} students={students} round={round} onChange={setRound} opener={opener} onClose={() => setOpen(false)} />}
  </div>;
}

/** As large as the screen allows: the longest word fits the width, and the whole name the height. */
function nameSize(name: string) {
  const word = Math.min(24, Math.max(...name.split(/[\s-]+/).map(part => part.length)));
  return `min(20vmin, ${(130 / word).toFixed(2)}vw, ${(96 / Math.sqrt(name.length)).toFixed(2)}vmin)`;
}

/** Takes the focus into a screen over the page and gives it back to the button that opened it. */
export function useModal(dialog: RefObject<HTMLDivElement | null>, opener: RefObject<HTMLButtonElement | null>) {
  useEffect(() => {
    // As in the student preview: the page behind stays out of reach of Tab and screen readers.
    const behind = [...document.body.children].filter(element => element !== dialog.current && !element.hasAttribute("inert"));
    behind.forEach(element => element.setAttribute("inert", ""));
    dialog.current?.focus();
    return () => {
      behind.forEach(element => element.removeAttribute("inert"));
      opener.current?.focus();
    };
  }, [dialog, opener]);
}

export function ScreenButtons({ dialog, onClose }: { dialog: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  const t = useT();
  return <span className="row" style={{ marginLeft: "auto" }}>
    {document.fullscreenEnabled && <button type="button" className="btn board-full" onClick={() => { dialog.current?.focus(); void dialog.current?.requestFullscreen().catch(() => undefined); }}>{t.testPage.qrFullscreen}</button>}
    <button type="button" className="btn" onClick={onClose}>{t.testPage.qrClose}</button>
  </span>;
}

type ScreenProps = {
  className: string;
  students: Student[];
  round: Round;
  onChange: (round: Round) => void;
  opener: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/** The whole class sees this screen: names only. */
function PickerScreen({ className, students, round, onChange, opener, onClose }: ScreenProps) {
  const t = useT();
  const p = t.classes.picker;
  const dialog = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const { queue, current, called, absent } = round;
  const label = (id: string) => students.find(student => student.id === id)?.label ?? "";
  const allAway = !current && !called.length;
  const shown = current ? label(current) : allAway ? p.allAway : p.done;

  useModal(dialog, opener);
  useEffect(() => {
    // An open list may have scrolled the name away.
    dialog.current?.scrollTo(0, 0);
    // On opening, and when the button just pressed is gone.
    if (!dialog.current?.contains(document.activeElement)) dialog.current?.focus();
  }, [round]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") return onClose();
    const press = event.key === " " || event.key === "Enter";
    // A focused button keeps these keys to itself; a held key calls one student, not a dozen.
    if (press && (event.target as HTMLElement).matches("button, summary")) { if (event.repeat) event.preventDefault(); return; }
    // Presentation clickers send PageDown.
    if (!press && event.key !== "ArrowRight" && event.key !== "PageDown") return;
    event.preventDefault();
    if (!event.repeat) onChange(callNext(round));
  }
  // After a click, unlike a key press, Space must call the next student and not press the same button again.
  const refocus = (event: MouseEvent) => { if (event.detail > 0) dialog.current?.focus(); };
  // The second click of a double one would skip a student.
  const once = (next: () => Round) => (event: MouseEvent) => { if (event.detail < 2) onChange(next()); };

  return createPortal(<div className="qr-overlay board picker" role="dialog" aria-modal="true" aria-label={p.open} aria-describedby={nameId} tabIndex={-1} ref={dialog} onKeyDown={onKeyDown} onClick={refocus}>
    <div className="board-bar">
      <b>{className}</b>
      {!allAway && <span>{p.left(queue.length, queue.length + called.length + (current ? 1 : 0))}</span>}
      <ScreenButtons dialog={dialog} onClose={onClose} />
    </div>
    <div className="board-body">
      <div className="picker-name" id={nameId} aria-live="polite" aria-atomic="true">
        <h2 style={{ fontSize: nameSize(shown) }}>{shown}</h2>
      </div>
      {called.length > 0 && <details>
        <summary>{p.called(called.length)}</summary>
        <ol>{called.map(id => <li key={id}>{label(id)}</li>)}</ol>
      </details>}
      {absent.length > 0 && <details>
        <summary>{p.away(absent.length)}</summary>
        <ul>{absent.map(id => <li key={id}>
          {label(id)} <button type="button" className="btn" aria-label={`${p.back}: ${label(id)}`} onClick={once(() => bringBack(round, id))}>{p.back}</button>
        </li>)}</ul>
      </details>}
    </div>
    <div className="board-bar board-nav">
      {current && <button type="button" className="btn" onClick={once(() => markAbsent(round))}>{p.absent}</button>}
      {/* The keys take each button away with its step: Enter pressed once more must not start a new round. */}
      {current ? <button key="next" type="button" className="btn primary" onClick={once(() => callNext(round))}>{p.next}</button>
        : allAway ? <button key="back" type="button" className="btn primary" onClick={once(() => startRound(absent))}>{p.allBack}</button>
        : <button key="again" type="button" className="btn primary" onClick={once(() => nextRound(round))}>{p.again}</button>}
    </div>
  </div>, document.body);
}
