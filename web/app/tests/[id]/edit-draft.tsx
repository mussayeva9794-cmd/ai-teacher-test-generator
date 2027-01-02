"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { clearEditDraft, contentMark, pruneEditDrafts, readEditDraft, saveEditDraft, type EditDraft } from "@/lib/edit-draft";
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
  const keep = useRef(() => {});
  keep.current = () => {
    if (!test || offer || signedOut.current) return;
    if (dirty) saveEditDraft(test.owner_id, test.id, { at: editedAt.current, base: contentMark(saved), title: test.title, variants: test.variants });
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
  function settle(restored: boolean) {
    if (test && !restored) clearEditDraft(test.owner_id, test.id);
    stored.current = restored;
    setOffer(null);
  }
  return { offer, settle };
}

export function DraftOffer({ draft, saved, disabled, onRestore, onDiscard }: { draft: EditDraft; saved: Saved; disabled: boolean; onRestore: () => void; onDiscard: () => void }) {
  const { t: { editDraft: d }, date } = useI18n();
  const today = date(draft.at) === date(Date.now());
  return <div className="page-notice"><div className="notice small">
    <div role="status"><b>{d.found(date(draft.at, today ? "time" : "dayTimeLong"))}</b> {draft.base === contentMark(saved) ? d.choose : d.changed}</div>
    <div className="row" style={{ marginTop: 10, flexWrap: "wrap", justifyContent: "flex-start" }}><button type="button" className="btn" disabled={disabled} onClick={onRestore}>{d.restore}</button><button type="button" className="btn ghost" disabled={disabled} onClick={() => { if (window.confirm(d.confirmDiscard)) onDiscard(); }}>{d.discard}</button></div>
  </div></div>;
}
