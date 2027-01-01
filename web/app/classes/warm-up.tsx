"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client";
import type { BoardQuestion } from "@/lib/board-review";
import type { ClassTopic } from "@/lib/class-topics";
import { serverMessage } from "@/lib/i18n/server-message";
import type { TestRow } from "@/lib/types";
import { warmUpSets, warmUpTests } from "@/lib/warm-up";
import { useT } from "../i18n-provider";

// The newest press of any warm-up button on the page; an older one that is still loading must not open its board any more.
let latest = 0;

type Board = typeof import("../tests/[id]/board-review").BoardReview;

/** A few questions on the weakest topics, from tests the class has taken, straight on the board. Nothing is created or saved. */
export function WarmUp({ topics }: { topics: ClassTopic[] }) {
  const t = useT();
  const w = t.classes.topics.warmUp;
  const [ready, setReady] = useState<{ sets: BoardQuestion[][]; Board: Board; partial: boolean } | null>(null);
  const [set, setSet] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [none, setNone] = useState<"none" | "unread" | null>(null);
  const [error, setError] = useState("");
  const opener = useRef<HTMLButtonElement>(null);

  async function load(next: number, press: number, focused: Element | null) {
    setLoading(true); setError(""); setNone(null);
    try {
      let failure: unknown;
      const ids = warmUpTests(topics);
      // A deleted test is simply left out; after any other failure the rest is shown, and the next press loads again.
      const tests = (await Promise.all(ids.map(id => api<{ test: TestRow }>(`/api/tests/${id}`).then(({ test }) => [test], cause => {
        if (!(cause instanceof Error && cause.message === "Test not found.")) failure = cause;
        return [];
      })))).flat();
      const sets = warmUpSets(topics, tests);
      // What an earlier press has loaded is still good when this time nothing comes.
      if (!sets.length && !ready && failure) throw failure;
      if (!sets.length && !ready) { setNone(ids.length && !tests.length ? "unread" : "none"); return; }
      // The board brings the formulas with it, so the page loads it only now.
      const { BoardReview } = await import("../tests/[id]/board-review");
      const found = sets.length || !ready ? { sets, Board: BoardReview, partial: Boolean(failure) } : ready;
      setReady(found); setSet(next < found.sets.length ? next : 0);
      // A teacher who has meanwhile turned to something else is not interrupted: the next press opens the board at once.
      const busy = document.querySelector("[role=dialog]") || ![null, document.body, opener.current, focused].includes(document.activeElement);
      if (press === latest && !busy) setOpen(true);
    } catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", w.failed)); }
    finally { setLoading(false); }
  }
  function show(button: HTMLButtonElement, next: number) {
    opener.current = button; // focus comes back here
    const press = ++latest;
    if (!ready || ready.partial) return void load(next, press, document.activeElement);
    setSet(next); setOpen(true);
  }

  return <div className="stack" style={{ gap: 8 }}>
    <div className="row progress-actions">
      <button type="button" className="btn primary" disabled={loading} aria-busy={loading} onClick={event => show(event.currentTarget, set)}>{loading ? w.loading : w.open}</button>
      {ready && ready.sets.length > 1 && <button type="button" className="btn" disabled={loading} onClick={event => show(event.currentTarget, (set + 1) % ready.sets.length)}>{w.other}</button>}
    </div>
    {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small" role="status">{none ? w[none] : w.note}</p>}
    {open && ready && <ready.Board t={t} whole items={ready.sets[set]} variant="" wording={{ title: w.open, leave: w.leave }} opener={opener} onClose={() => setOpen(false)} />}
  </div>;
}
