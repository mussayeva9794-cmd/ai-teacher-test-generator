"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client";
import type { BoardQuestion } from "@/lib/board-review";
import type { ClassTopic } from "@/lib/class-topics";
import { serverMessage } from "@/lib/i18n/server-message";
import type { TestRow } from "@/lib/types";
import { warmUpSets, warmUpTests } from "@/lib/warm-up";
import { useT } from "../i18n-provider";

type Board = typeof import("../tests/[id]/board-review").BoardReview;

/** A few questions on the weakest topics, from tests the class has taken, straight on the board. Nothing is created or saved. */
export function WarmUp({ topics }: { topics: ClassTopic[] }) {
  const t = useT();
  const w = t.classes.topics.warmUp;
  const [ready, setReady] = useState<{ sets: BoardQuestion[][]; Board: Board } | null>(null);
  const [set, setSet] = useState(0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [none, setNone] = useState(false);
  const [error, setError] = useState("");
  const opener = useRef<HTMLButtonElement>(null);

  async function load() {
    setLoading(true); setError(""); setNone(false);
    try {
      let failure: unknown;
      // A deleted test is simply left out; any other failure matters only when nothing else can be shown.
      const tests = await Promise.all(warmUpTests(topics).map(id => api<{ test: TestRow }>(`/api/tests/${id}`).then(({ test }) => [test], cause => {
        if (!(cause instanceof Error && cause.message === "Test not found.")) failure = cause;
        return [];
      })));
      const sets = warmUpSets(topics, tests.flat());
      if (!sets.length && failure) throw failure;
      if (!sets.length) { setNone(true); return; }
      // The board brings the formulas with it, so the page loads it only now.
      const { BoardReview } = await import("../tests/[id]/board-review");
      setReady({ sets, Board: BoardReview }); setOpen(true);
    } catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "", w.failed)); }
    finally { setLoading(false); }
  }
  function show(button: HTMLButtonElement, next: number) {
    opener.current = button; // focus comes back here
    if (!ready) return void load();
    setSet(next); setOpen(true);
  }

  return <div className="stack" style={{ gap: 8 }}>
    <div className="row progress-actions">
      <button type="button" className="btn primary" disabled={loading} aria-busy={loading} onClick={event => show(event.currentTarget, set)}>{loading ? w.loading : w.open}</button>
      {ready && ready.sets.length > 1 && <button type="button" className="btn" onClick={event => show(event.currentTarget, (set + 1) % ready.sets.length)}>{w.other}</button>}
    </div>
    {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small" role="status">{none ? w.none : w.note}</p>}
    {open && ready && <ready.Board t={t} whole items={ready.sets[set]} variant="" wording={{ title: w.open, leave: w.leave }} opener={opener} onClose={() => setOpen(false)} />}
  </div>;
}
