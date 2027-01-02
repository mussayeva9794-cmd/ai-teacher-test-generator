"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { clearEditDraft, contentMark, hasStoredSession, isOutdatedDraft, pruneEditDrafts, readEditDraft, saveEditDraft, type EditDraft } from "@/lib/edit-draft";
import { browserClient } from "@/lib/supabase";
import type { TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";

type Saved = Pick<TestRow, "title" | "variants">;

/**
 * Keeps unsaved edits in the browser and offers those of an earlier visit. While the offer is open the page
 * locks editing, so there is never a second set of edits that could replace the offered one.
 */
export function useEditDraft(test: TestRow | null, saved: Saved, dirty: boolean) {
  const [offer, setOffer] = useState<EditDraft | null>(null);
  const owner = test?.owner_id, testId = test?.id;
  const editedAt = useRef(0);
  const stored = useRef(false); // the draft in the browser belongs to this page, not to another tab
  const signedOut = useRef(false);
  const sending = useRef<string>(undefined); // the mark of the last content sent to be saved
  const restored = useRef<{ base: string; saved: Saved } | null>(null); // until the next save these edits belong to the version they were made for
  const keep = useRef(() => {});
  keep.current = () => {
    if (!test || offer || signedOut.current || !hasStoredSession()) return;
    if (!dirty || restored.current?.saved !== saved) restored.current = null;
    if (dirty) saveEditDraft(test.owner_id, test.id, { at: editedAt.current, base: restored.current?.base ?? contentMark(saved), sent: sending.current, title: test.title, variants: test.variants });
    else if (stored.current) clearEditDraft(test.owner_id, test.id);
    stored.current = dirty;
  };
  // Before the first paint of the test: nothing can be edited ahead of the offer.
  useLayoutEffect(() => {
    if (!test) return;
    const draft = readEditDraft(test.owner_id, test.id);
    // The save may have reached the server after the page was left.
    if (draft && contentMark(draft) === contentMark(saved)) clearEditDraft(test.owner_id, test.id);
    else setOffer(draft);
  }, [owner, testId]);
  useEffect(() => {
    if (!dirty) return keep.current();
    editedAt.current = Date.now();
    const timer = setTimeout(() => keep.current(), 600);
    return () => clearTimeout(timer);
  }, [test, dirty]);
  // A phone may close a hidden page without another word; Back only unmounts this one.
  useEffect(() => {
    const flush = () => keep.current();
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", flush); document.removeEventListener("visibilitychange", hidden); flush(); };
  }, []);
  useEffect(() => {
    if (!owner) return;
    const { data } = browserClient().auth.onAuthStateChange((event, session) => {
      signedOut.current = event === "SIGNED_OUT" || Boolean(session && session.user.id !== owner);
      if (signedOut.current) { pruneEditDrafts(session?.user.id ?? ""); setOffer(null); }
    });
    return () => data.subscription.unsubscribe();
  }, [owner]);
  /** Closes the offer: its edits are now on the page, or not needed. */
  function settle(restore: boolean) {
    if (test && !restore) clearEditDraft(test.owner_id, test.id);
    if (restore && offer) {
      // What the teacher was saving then may be the saved test by now, or still be on its way.
      restored.current = { base: isOutdatedDraft(offer, saved) ? offer.base : contentMark(saved), saved };
      sending.current = offer.sent;
    }
    stored.current = restore;
    setOffer(null);
  }
  return { offer, settle, sending };
}

export function DraftOffer({ draft, saved, announce, onRestore, onDiscard }: { draft: EditDraft; saved: Saved; announce: (text: string) => void; onRestore: () => void; onDiscard: () => void }) {
  const { t: { editDraft: d }, date } = useI18n();
  const found = d.found(date(draft.at, date(draft.at) === date(Date.now()) ? "time" : "dayTimeLong"));
  const text = `${isOutdatedDraft(draft, saved) ? `${d.changed} ` : ""}${d.choose}`;
  // A screen reader speaks only of text that appears in a region already on the page.
  useEffect(() => announce(`${found} ${text}`), [found, text]);
  return <div className="notice small" style={{ marginBottom: 18 }}>
    <div id="draft-offer"><b>{found}</b> {text}</div>
    <div className="row" style={{ marginTop: 10, flexWrap: "wrap", justifyContent: "flex-start" }}><button type="button" className="btn" onClick={onRestore}>{d.restore}</button><button type="button" className="btn ghost" onClick={() => { if (window.confirm(d.confirmDiscard)) onDiscard(); }}>{d.discard}</button></div>
  </div>;
}
