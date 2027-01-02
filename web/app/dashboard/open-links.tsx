"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { variantLabel } from "@/lib/labels";
import { linkState, localInputValue } from "@/lib/link-state";
import { daysUntil, isStale, SHOWN_LINKS, SHOWN_ON_PHONE, type OpenLink } from "@/lib/open-links";
import { classReminder } from "@/lib/reminder";
import { useI18n } from "../i18n-provider";
import { MessagePanel, type MessageState } from "../tests/[id]/share-message";

// The library waits this long for the panel, so that it does not jump down when the panel arrives.
const SETTLE_MS = 600;

/** What students can take now and how many have submitted. Nothing is shown before it loads, after a failure or without open links. */
export function OpenLinks({ onSettled }: { onSettled: (settled: true) => void }) {
  const o = useI18n().t.openLinks;
  const [links, setLinks] = useState<OpenLink[]>([]);
  const [all, setAll] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    let request: AbortController | undefined;
    const load = () => {
      if (document.hidden) return;
      request?.abort();
      request = new AbortController();
      // After a failed refresh the last known numbers stay.
      api<{ links: OpenLink[] }>("/api/links/open", { signal: request.signal }).then(result => setLinks(result.links), () => {})
        .finally(() => onSettled(true));
    };
    load();
    const settle = setTimeout(() => onSettled(true), SETTLE_MS);
    // A teacher comes back to this page between lessons: the numbers are asked for again.
    document.addEventListener("visibilitychange", load);
    // Deadlines pass while the page is open.
    const timer = setInterval(() => tick(count => count + 1), 30_000);
    return () => { document.removeEventListener("visibilitychange", load); clearInterval(timer); clearTimeout(settle); request?.abort(); };
  }, [onSettled]);

  const open = links.filter(link => linkState({ is_active: true, settings: link }) === "open");
  if (!open.length) return null;
  const first = open.filter(link => !isStale(link)).slice(0, SHOWN_LINKS);
  const shown = all ? open : first;
  return <section className="panel open-links" aria-labelledby="open-links-title">
    <h2 id="open-links-title">{o.title}</h2>
    {!first.length && <p className="muted small">{o.onlyOld}</p>}
    <ul id="open-links-list" className={all ? undefined : "first-links"}>{shown.map(link => <OpenLinkRow key={link.id} link={link}
      twins={open.filter(other => other !== link && other.test_id === link.test_id && other.class_id === link.class_id && other.listed === link.listed)} />)}</ul>
    {/* CSS hides the rows after SHOWN_ON_PHONE on a narrow screen, so there the button may be needed when elsewhere it is not. */}
    {Math.min(first.length, SHOWN_ON_PHONE) < open.length && <button type="button" className={first.length < open.length ? "btn" : "btn phone-only"} aria-expanded={all} aria-controls="open-links-list" onClick={() => setAll(!all)}>{all ? o.showLess : o.showAll(open.length)}</button>}
  </section>;
}

/** `twins`: other open links of the same students to this test. The variant tells them apart, or else the time of creation. */
function OpenLinkRow({ link, twins }: { link: OpenLink; twins: OpenLink[] }) {
  const { t, date } = useI18n(), o = t.openLinks;
  const [message, setMessage] = useState<MessageState>({ open: false, draft: null });
  const { title, deadline_at: deadline, submitted, total } = link;
  const group = [link.class_name ?? (link.listed ? o.listed : o.anyone), twins.length > 0 && variantLabel(link.variant_name, t),
    twins.some(other => other.variant_name === link.variant_name) && o.created(date(link.created_at, "dayTime"))].filter(Boolean).join(" · ");
  const about = `${title}, ${group}`;
  const count = t.testPage.qrSubmitted(submitted, total);
  const days = deadline ? daysUntil(deadline) : null;
  const time = deadline && localInputValue(Date.parse(deadline)).slice(11);
  const closes = !deadline || days === null ? o.noDeadline : days === 0 ? o.today(time!) : days === 1 ? o.tomorrow(time!) : o.daysLeft(days, date(deadline, "dayTime"));
  return <li>
    <div className="open-link-about"><h3>{title}</h3><p className="small"><b>{group}</b><span className={days === 0 ? "closes-today" : "muted"}>{closes}</span></p></div>
    <div className="open-link-count small"><span>{count}</span>
      {total !== null && <div className="item-bar" role="progressbar" aria-label={about} aria-valuemin={0} aria-valuemax={total} aria-valuenow={submitted} aria-valuetext={count}><span style={{ width: `${submitted / total * 100}%` }} /></div>}
    </div>
    <Link className="btn" href={`/tests/${link.test_id}?tab=results`} aria-label={`${t.testPage.tabResults}: ${about}`}>{t.testPage.tabResults}</Link>
    {/* Without names: who exactly has not submitted is on the results page. The text about signing in fits only a class. */}
    {link.class_name && total !== null && submitted < total && <MessagePanel label={t.reminder.open} about={about} state={message} onState={setMessage}
      ready={classReminder(link, { url: link.url, settings: link })} />}
  </li>;
}
