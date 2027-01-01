"use client";

import { useId, useLayoutEffect, useState, type KeyboardEvent } from "react";
import { applyTextSize, readTextSize, saveTextSize, TEXT_SIZES, type TextSize as Size } from "@/lib/text-size";
import { useT } from "./i18n-provider";

/**
 * A control in the header of the pages a student reads: opens a row with three text
 * sizes. Only an attribute of <html> changes, so the questions are not touched.
 */
export function TextSize() {
  const st = useT().student;
  const id = useId();
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState<Size>("normal");

  // Other pages keep their usual size, so it goes away together with the control.
  useLayoutEffect(() => {
    const saved = readTextSize();
    setSize(saved); applyTextSize(saved);
    return () => applyTextSize("normal");
  }, []);

  const choose = (next: Size) => { setSize(next); applyTextSize(next); saveTextSize(next); };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || !open) return;
    setOpen(false);
    event.currentTarget.querySelector("button")?.focus();
  };

  // Without the default of mousedown the answer field keeps focus, and a phone keeps its keyboard open.
  return <div className="text-size" onMouseDown={event => event.preventDefault()} onKeyDown={onKeyDown}>
    <button type="button" className="text-size-toggle" aria-label={st.textSize} title={st.textSize} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{st.textSizeSign}</button>
    <div className="text-size-panel" id={id} role="group" aria-label={st.textSize} hidden={!open}>
      <span aria-hidden="true">{st.textSize}</span>
      {TEXT_SIZES.map(option => <button type="button" key={option} aria-label={st.textSizes[option]} title={st.textSizes[option]} aria-pressed={size === option} onClick={() => choose(option)}>{st.textSizeSign[0]}</button>)}
    </div>
  </div>;
}
