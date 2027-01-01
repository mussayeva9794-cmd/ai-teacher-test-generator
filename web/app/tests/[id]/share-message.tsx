"use client";

import { useId, useRef, useState } from "react";
import { shareMessage, whatsappUrl, type MessageLink } from "@/lib/share-message";
import type { TestRow } from "@/lib/types";
import { useT } from "../../i18n-provider";

/** A ready message about one test link that the teacher can edit, copy or send to the class chat. */
export function ShareMessage({ test, link, startOpen = false }: { test: TestRow; link: MessageLink; startOpen?: boolean }) {
  const m = useT().shareMessage;
  const panelId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(startOpen);
  // null until the teacher edits the text; the edit survives closing the panel.
  const [draft, setDraft] = useState<string | null>(null);
  const [copy, setCopy] = useState<"" | "done" | "failed">("");
  const text = draft ?? shareMessage(test, link);

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setCopy("done");
    } catch {
      setCopy("failed");
      field.current?.focus();
      field.current?.select();
    }
  }

  return <div className="share-message">
    <button type="button" className="btn" aria-expanded={open} aria-controls={panelId} onClick={() => { setOpen(!open); setCopy(""); }}>{m.open}</button>
    <div id={panelId}>{open && <div className="stack">
      <label className="field">{m.field}<textarea ref={field} rows={9} value={text} onChange={event => { setDraft(event.target.value); setCopy(""); }} /></label>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => void copyText()}>{m.copy}</button>
        <a className="btn" href={whatsappUrl(text)} target="_blank" rel="noopener noreferrer">{m.whatsapp}</a>
      </div>
      {copy === "done" && <div className="success small" role="status">{m.copied}</div>}
      {copy === "failed" && <div className="error small" role="alert">{m.copyFailed}</div>}
    </div>}</div>
  </div>;
}
