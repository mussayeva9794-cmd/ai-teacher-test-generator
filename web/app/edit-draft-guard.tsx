"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { hasEditDrafts, pruneEditDrafts } from "@/lib/edit-draft";

/** On every page, since a teacher can sign out on any: unsaved edits of a test do not stay in the browser for another person. */
export function EditDraftGuard() {
  const pathname = usePathname();
  useEffect(() => {
    if (!hasEditDrafts()) return;
    let stop = () => {}, left = false;
    void import("@/lib/supabase").then(({ browserClient }) => {
      if (left) return;
      const { data } = browserClient().auth.onAuthStateChange((event, session) => {
        // No session at the start may only mean no connection: the edits wait for their teacher.
        if (session || event === "SIGNED_OUT") pruneEditDrafts(session?.user.id ?? "");
      });
      stop = () => data.subscription.unsubscribe();
    }).catch(() => undefined);
    return () => { left = true; stop(); };
  }, [pathname]);
  return null;
}
