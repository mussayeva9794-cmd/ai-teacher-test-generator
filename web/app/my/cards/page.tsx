"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Brand } from "../../brand";
import { EmptyIllustration } from "../../illustrations";
import { LanguageSwitcher } from "../../language-switcher";
import { useI18n } from "../../i18n-provider";
import { TextSize } from "../../text-size";
import { Deck } from "./deck";
import { api } from "@/lib/client";
import { browserClient } from "@/lib/supabase";
import { serverMessage } from "@/lib/i18n/server-message";
import type { MyAttempt } from "@/lib/my-attempts";
import { loadRevision, readKnown, REVISION_TESTS, saveKnown, type RevisionCard } from "@/lib/revision-cards";

export default function RevisionPage() {
  const router = useRouter();
  const { t, date } = useI18n();
  const r = t.revision;
  const [cards, setCards] = useState<RevisionCard[] | null>(null);
  const [failed, setFailed] = useState(0);
  const [error, setError] = useState("");
  const [userId, setUserId] = useState("");
  const [known, setKnown] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const [testId, setTestId] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await browserClient().auth.getSession();
      if (!active) return;
      if (!data.session) { router.replace("/login?next=/my/cards"); return; }
      const loaded = await loadRevision(async () => (await api<{ attempts: MyAttempt[] }>("/api/my/attempts")).attempts, path => api(path));
      if (!active) return;
      setUserId(data.session.user.id); setKnown(readKnown(data.session.user.id));
      setTestId(id => loaded.cards.some(card => card.test.id === id) ? id : "");
      setCards(loaded.cards); setFailed(loaded.failed); setAll(!loaded.cards.some(card => card.mistake));
    })().catch(cause => {
      if (!active) return;
      if (cause instanceof Error && cause.message === "Student account required.") { router.replace("/dashboard"); return; }
      setError(serverMessage(t, cause instanceof Error ? cause.message : "", t.my.loadFailed));
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, tries]);

  const mark = (ids: string[], knows: boolean) => {
    const next = new Set([...known].filter(id => !ids.includes(id)).concat(knows ? ids : []));
    setKnown(next); saveKnown(userId, next);
  };
  const tests = [...new Map(cards?.map(card => [card.test.id, card.test])).values()].sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
  const ofTest = cards?.filter(card => !testId || card.test.id === testId) ?? [];
  const mistakes = ofTest.filter(card => card.mistake);
  const shown = all ? ofTest : mistakes;
  const reload = <button type="button" className="btn" onClick={() => { setCards(null); setError(""); setFailed(0); setTries(tries + 1); }}>{r.retry}</button>;

  return <div className="wrap"><header className="topbar"><Brand /><LanguageSwitcher /><TextSize /><nav className="navlinks" aria-label={t.nav.main}><Link className="btn ghost" href="/my">{t.my.title}</Link></nav></header>
    {/* The second tap of a double one lands on whatever the first has put there: the next card, another round. */}
    <main className="revision" onClickCapture={event => { if (event.detail > 1) event.stopPropagation(); }}>
      <section className="page-head"><div className="eyebrow">{t.my.eyebrow}</div><h1>{r.open}</h1><p className="muted">{r.lead(REVISION_TESTS)}</p></section>
      {error ? <div className="error stack" role="alert"><span>{error}</span>{reload}</div> : !cards ? <div className="panel" role="status">{t.common.loading}</div> : <>
        {failed > 0 && <div className="notice stack" role="alert"><span>{r.failed(failed)}</span>{reload}</div>}
        {cards.length > 0 ? <>
          {tests.length > 1 && <label className="field">{t.my.test}<select value={testId} onChange={event => setTestId(event.target.value)}>
            <option value="">{r.allTests}</option>{tests.map(test => <option value={test.id} key={test.id}>{test.title}, {date(test.submitted_at)}</option>)}
          </select></label>}
          <div className="tabs review-tabs" role="group" aria-label={t.student.reviewFilter}>
            <button type="button" className={all ? "" : "active"} aria-pressed={!all} onClick={() => setAll(false)}>{t.student.reviewMistakes(mistakes.length)}</button>
            <button type="button" className={all ? "active" : ""} aria-pressed={all} onClick={() => setAll(true)}>{t.student.reviewAll} ({ofTest.length})</button>
          </div>
          {shown.length ? <Deck key={`${testId}:${all}`} cards={shown} known={known} onMark={mark} /> : <p className="success">{t.student.reviewNoMistakes}</p>}
        </> : !failed && <div className="panel soft empty-state page-enter draw-in"><EmptyIllustration /><div><h2>{r.emptyTitle}</h2><p className="muted">{r.emptyText}</p></div></div>}
      </>}
    </main>
  </div>;
}
