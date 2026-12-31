"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { liveCount, nextPoll, type Account, type LiveCount } from "@/lib/live-count";
import { emailOf, type SubmittedAttempt } from "@/lib/not-submitted";
import type { ClassRow, ShareSettings } from "@/lib/types";
import { useT } from "../../i18n-provider";

export type CountedLink = { id: string; class_id: string | null; settings: ShareSettings | null };

/**
 * How many students have submitted; asks again by itself while it is on a visible screen. No names.
 * A student has one attempt per test, whatever the link, so a class is counted by the whole test and other links by themselves.
 */
export function SubmittedCount({ testId, link }: { testId: string; link: CountedLink }) {
  const p = useT().testPage;
  const [count, setCount] = useState<LiveCount | null>(null);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    let timer = 0, failed = 0;
    let request: AbortController | null = null;
    let members: ClassRow["web_class_members"] | undefined, listed: Account[] = [], found: Account[] = [], listedFor: string | null = null;
    const stop = () => { window.clearTimeout(timer); request?.abort(); request = null; };
    const poll = async () => {
      const current = request = new AbortController(), { signal } = current;
      let limit = window.setTimeout(() => current.abort(), 20_000);
      try {
        const { students } = await api<{ students: string[] }>(`/api/tests/${testId}/attempts?submitters=true${link.class_id ? "" : `&link=${link.id}`}`, { signal });
        const submitted = students.sort().join();
        const show = () => setCount(liveCount(students, members, [...listed, ...found], link.settings?.allowed_students));
        // The class list is read again only with new submissions: students join it, or are tied to it, during the lesson.
        const changed = Boolean(link.class_id) && submitted !== listedFor;
        if (changed) {
          const { classes } = await api<{ classes: ClassRow[] }>("/api/classes", { signal });
          members = classes.find(row => row.id === link.class_id)?.web_class_members ?? [];
          listed = classes.flatMap(row => row.web_class_members);
        }
        if (request !== current) return;
        listedFor = submitted;
        failed = 0;
        setFailures(0);
        show();
        // Someone on no list may have come by an open link: their email tells whether they are in the class. The known
        // number is already shown, so a slow or failed lookup is dropped until somebody else submits.
        const known = new Set([...listed, ...found].map(account => account.student_id));
        if (changed && members?.some(member => !member.student_id) && students.some(student => !known.has(student))) {
          window.clearTimeout(limit);
          limit = window.setTimeout(() => current.abort(), 8_000);
          const all = await api<{ attempts: SubmittedAttempt[] }>(`/api/tests/${testId}/attempts?all=true`, { signal }).catch(() => null);
          if (request !== current) { listedFor = null; return; } // hidden meanwhile: asked again when seen
          if (all) { found = all.attempts.map(attempt => ({ student_id: attempt.student_id, email: emailOf(attempt) })); show(); }
        }
      } catch {
        if (request !== current) return; // closed or hidden meanwhile
        failed += 1;
      } finally { window.clearTimeout(limit); }
      setFailures(failed);
      timer = window.setTimeout(poll, nextPoll(failed));
    };
    const follow = () => { stop(); if (!document.hidden) void poll(); };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => { document.removeEventListener("visibilitychange", follow); stop(); };
  }, [testId, link]);

  return <div className="qr-count" role="status">
    <b>{p.qrSubmitted(count?.submitted ?? "—", count?.total ?? null)}</b>
    {count && count.submitted === count.total && <span>{p.qrAllSubmitted}</span>}
    {failures > 1 && <small className="muted">{p.qrCountStale}</small>}
  </div>;
}
