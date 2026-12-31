"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { CAPITAL_KEY, kazakhLetters, letterRange } from "@/lib/kazakh-keys";
import { useT } from "../../i18n-provider";

/** Keys for the Kazakh letters. They type into the field, so the answer is saved the same way as from the keyboard. */
export function KazakhKeys({ field }: { field: RefObject<HTMLTextAreaElement | null> }) {
  const st = useT().student;
  const [capital, setCapital] = useState(false);
  const [active, setActive] = useState(0);
  const used = useRef(false);
  const composing = useRef(false);

  useEffect(() => {
    const target = field.current;
    const onFocus = () => { used.current = true; };
    if (target && target === document.activeElement) onFocus();
    const onCompose = (event: Event) => { composing.current = event.type === "compositionstart"; };
    const events = [["focus", onFocus], ["compositionstart", onCompose], ["compositionend", onCompose]] as const;
    events.forEach(([name, listener]) => target?.addEventListener(name, listener));
    return () => events.forEach(([name, listener]) => target?.removeEventListener(name, listener));
  }, [field]);

  function type(letter: string) {
    const target = field.current;
    if (!target || target.readOnly || target.matches(":disabled")) return;
    const range = letterRange(target, used.current);
    // Phone keyboards hold the word being typed open and would write over the letter; leaving the field commits the word.
    if (range && composing.current) target.blur();
    if (document.activeElement !== target) {
      target.focus();
      if (range) target.setSelectionRange(...range);
    }
    if (!range) return;
    const before = target.value;
    // Deprecated, but the only way that keeps undo; it is typing, not a paste, for the page and for strict mode.
    document.execCommand("insertText", false, letter);
    if (target.value === before) {
      target.setRangeText(letter, ...range, "end");
      target.dispatchEvent(new Event("input", { bubbles: true }));
    }
    setCapital(false);
  }

  const buttons = (row: HTMLElement) => [...row.querySelectorAll("button")];
  // One Tab stop for the whole row: the key used last. The arrow keys move inside it.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const keys = buttons(event.currentTarget);
    keys[keys.indexOf(event.target as HTMLButtonElement) + step]?.focus();
  }

  // Without the default of mousedown the field keeps focus, and a phone keeps its keyboard open.
  return <div className="kazakh-keys" role="toolbar" aria-label={st.kazakhKeys} onMouseDown={event => event.preventDefault()} onKeyDown={onKeyDown}
    onFocus={event => setActive(buttons(event.currentTarget).findIndex(key => key.contains(event.target)))}>
    {kazakhLetters(capital).map((letter, i) => <button type="button" key={i} tabIndex={i === active ? 0 : -1} aria-label={st.kazakhLetter(letter)} onClick={() => type(letter)}>{letter}</button>)}
    <button type="button" tabIndex={active === 9 ? 0 : -1} aria-label={`${CAPITAL_KEY}: ${st.capitalLetter}`} title={st.capitalLetter} aria-pressed={capital} onClick={() => setCapital(!capital)}>{CAPITAL_KEY}</button>
  </div>;
}
