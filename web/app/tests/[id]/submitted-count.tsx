"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { liveCount, nextPoll, type LiveCount } from "@/lib/live-count";
import type { ClassRow, ShareSettings } from "@/lib/types";
import { useT } from "../../i18n-provider";

export type CountedLink = { id: string; class_id: string | null; settings: ShareSettings | null };

/** How many students have submitted by this link; asks again by itself while it is on a visible screen. No names. */
export function SubmittedCount({ testId, link }: { testId: string; link: CountedLink }) {
  const p = useT().testPage;
  const [count, setCount] = useState<LiveCount | null>(null);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    let timer = 0, failed = 0;
    let request: AbortController | null = null;
    let members: ClassRow["web_class_members"] | undefined, listedFor: string | null = null;
    const stop = () => { window.clearTimeout(timer); request?.abort(); request = null; };
    const poll = async () => {
      const current = request = new AbortController(), { signal } = current;
      const limit = window.setTimeout(() => current.abort(), 20_000);
      try {
        const { students } = await api<{ students: string[] }>(`/api/tests/${testId}/attempts?link=${link.id}`, { signal });
        const submitted = students.sort().join();
        // The class list is read again only with new submissions: students join it, or are tied to it, during the lesson.
        if (link.class_id && submitted !== listedFor) {
          const { classes } = await api<{ classes: ClassRow[] }>("/api/classes", { signal });
          members = classes.find(row => row.id === link.class_id)?.web_class_members;
        }
        if (request !== current) return;
        listedFor = submitted;
        failed = 0;
        setCount(liveCount(students, members, link.settings?.allowed_students));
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
