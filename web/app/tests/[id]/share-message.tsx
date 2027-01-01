"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { shareMessage, WHATSAPP_URL_LIMIT, whatsappUrl, type MessageLink } from "@/lib/share-message";
import type { TestRow } from "@/lib/types";
import { useT } from "../../i18n-provider";

/** A ready message about one test link that the teacher can edit, copy or send to the class chat. */
export function ShareMessage({ test, link, startOpen = false }: { test: TestRow; link: MessageLink; startOpen?: boolean }) {
  const [state, setState] = useState<MessageState>({ open: startOpen, draft: null });
  return <MessagePanel label={useT().shareMessage.open} ready={shareMessage(test, link)} state={state} onState={setState} />;
}

/** `draft` is null until the teacher edits the text; the edit survives closing the panel. */
export type MessageState = { open: boolean; draft: string | null };

/** The button and the panel of a message; notes for the teacher go above the text. */
export function MessagePanel({ label, about, ready, state: { open, draft }, onState, children }: { label: string; about?: string; ready: string; state: MessageState; onState: (state: MessageState) => void; children?: ReactNode }) {
  const m = useT().shareMessage;
  const panelId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [copy, setCopy] = useState({ text: "", ok: true }); // what was copied: a text that changed since then is not
  const text = draft ?? ready, whatsapp = whatsappUrl(text);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setCopy({ text, ok: true });
    } catch {
      setCopy({ text, ok: false });
      field.current?.focus();
      field.current?.select();
    }
  }

  return <div className="share-message">
    <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} aria-label={about && `${label}: ${about}`} onClick={() => { onState({ open: !open, draft }); setCopy({ text: "", ok: true }); }}>{label}</button>
    <div id={panelId}>{open && <div className="stack">
      {children}
      <label className="field">{m.field}<textarea ref={field} rows={9} value={text} onChange={event => { onState({ open, draft: event.target.value }); setCopy({ text: "", ok: true }); }} /></label>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void copyText()}>{m.copy}</button>
        {whatsapp.length <= WHATSAPP_URL_LIMIT ? <a className="btn" href={whatsapp} target="_blank" rel="noopener noreferrer">{m.whatsapp}</a> : <span className="muted small">{m.whatsappLong}</span>}
      </div>
      {text && copy.text === text && copy.ok && <div className="success small" role="status">{m.copied}</div>}
      {text && copy.text === text && !copy.ok && <div className="error small" role="alert">{m.copyFailed}</div>}
    </div>}</div>
  </div>;
}
