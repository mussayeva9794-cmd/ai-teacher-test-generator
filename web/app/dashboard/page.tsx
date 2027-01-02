"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EmptyIllustration } from "../illustrations";
import { InstallHint } from "../install-hint";
import { TeacherHeader } from "../teacher-nav";
import { OpenLinks } from "./open-links";
import { distinctTopic, languageLabel } from "@/lib/labels";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase";
import { api } from "@/lib/client";
import { sampleFile } from "@/lib/sample-test";
import type { TestRow } from "@/lib/types";
import { filterTests, searchTests, searchWords, sortTests, type TestFilter, type TestSort } from "@/lib/test-filter";
import { serverMessage } from "@/lib/i18n/server-message";
import { useI18n } from "../i18n-provider";

// Below this many tests the whole library is visible at a glance.
const SEARCH_FROM = 5;

// The running import of the sample outlives the page: a teacher who comes back meanwhile must not start another one.
type SampleImport = { owner: string; done: Promise<{ id: string }> };
let sampleImport: SampleImport | null = null;

export default function Dashboard() {
  const router = useRouter();
  const { t, intl, date, locale } = useI18n();
  const d = t.dashboard;
  const [tests, setTests] = useState<TestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [panelSettled, setPanelSettled] = useState(false);
  const [error, setError] = useState("");
  const [teacherOnly, setTeacherOnly] = useState(false);
  const [filter, setFilter] = useState<TestFilter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TestSort>("newest");
  const creatingSample = useRef(false); // set at once: a double click must not create two tests
  const mounted = useRef(false);
  const teacherId = useRef("");
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const foundRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    browserClient().auth.getSession().then(({ data }) => {
      if (!data.session) { router.replace("/login?next=/dashboard"); return; }
      if (!active) return;
      teacherId.current = data.session.user.id;
      const running = sampleImport?.owner === teacherId.current ? sampleImport.done : null;
      const listed = api<{ tests: TestRow[] }>("/api/tests").then(result => { if (active) setTests(result.tests); })
        .catch(cause => {
          if (!active) return;
          if (cause instanceof Error && cause.message === "Teacher sign-in required.") {
            setTeacherOnly(true);
            setError(d.teacherOnly);
          } else {
            setError(serverMessage(t, cause instanceof Error ? cause.message : "", d.loadFailed));
          }
        })
        .finally(() => { if (active) setLoading(false); });
      if (running) void followSample(listed.then(() => running), () => false);
    });
    return () => { active = false; };
  }, [router]);

  /** Waits for the import. The sample opens only if the teacher is still here and `stays`; otherwise the list shows it. */
  async function followSample(done: SampleImport["done"], stays: () => boolean) {
    creatingSample.current = true; setSampleBusy(true); setSampleError("");
    try {
      const { id } = await done;
      if (!mounted.current) return;
      if (stays()) { router.push(`/tests/${id}?sample=1`); return; }
      await api<{ tests: TestRow[] }>("/api/tests").then(result => { setTests(result.tests); setError(""); }, () => setError(d.loadFailed));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      // The teacher has not chosen any file, so the error does not speak of one.
      setSampleError(serverMessage(t, message === "Could not create the test from the file." ? "" : message, d.sampleFailed));
    }
    setSampleBusy(false); creatingSample.current = false;
  }
  async function createSample() {
    if (creatingSample.current) return;
    const current: SampleImport = { owner: teacherId.current, done: api<{ id: string }>("/api/tests/import", { method: "POST", body: sampleFile(locale) })
      .finally(() => { if (sampleImport === current) sampleImport = null; }) };
    sampleImport = current;
    // The chosen page may load longer than the import takes: this page is still shown then, but the choice is made.
    let left = false;
    const noteLeaving = (event: MouseEvent) => {
      const control = (event.target as Element).closest<HTMLElement>("a[href], .topbar button");
      if (!control || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!(control instanceof HTMLAnchorElement) || (control.origin === location.origin && control.target !== "_blank")) left = true;
    };
    document.addEventListener("click", noteLeaving, true);
    try { await followSample(current.done, () => !left); }
    finally { document.removeEventListener("click", noteLeaving, true); }
  }

  const searching = searchWords(query).length > 0;
  const matches = searchTests(tests, query);
  // Tab counts are the size of the library, not of the search result.
  const count = (value: TestFilter) => filterTests(tests, value).length;
  // With nothing left to check its tab is gone, so the whole library is shown.
  const view = filter === "to_check" && !count("to_check") ? "all" : filter;
  const visible = sortTests(filterTests(matches, view), sort, intl);
  const tabs: [TestFilter, string][] = [["all", d.filterAll], ...(count("to_check") ? [["to_check", d.filterToCheck] as [TestFilter, string]] : []), ["draft", d.filterDraft], ["published", d.filterPublished], ["archived", d.filterArchived]];
  return <div className="wrap"><TeacherHeader current="tests" limited={teacherOnly} /><InstallHint />
    <section className="page-head"><div className="eyebrow">{d.eyebrow}</div><h1>{d.title}</h1><p className="muted">{d.lead}</p>{!teacherOnly && <p className="guide-link small"><Link href="/help">{t.help.title}</Link></p>}</section>
    {!teacherOnly && <OpenLinks onSettled={setPanelSettled} />}
    {!teacherOnly && <div className="toolbar"><div className="tabs" ref={tabsRef}>{tabs.map(([value,label]) => <button key={value} className={view === value ? "active" : ""} aria-pressed={view === value} onClick={() => setFilter(value)}>{label}{!loading && <span className="tab-count">{count(value)}</span>}</button>)}</div><Link className="btn primary" href="/create">{d.create}</Link></div>}
    {tests.length >= SEARCH_FROM && <div className="library-tools" role="search">
      <label className="field">{d.search}<input ref={searchRef} type="search" autoComplete="off" enterKeyHint="search" maxLength={120} placeholder={d.searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field">{d.sort}<select value={sort} onChange={event => setSort(event.target.value as TestSort)}><option value="newest">{d.sortNewest}</option><option value="oldest">{d.sortOldest}</option><option value="title">{d.sortTitle}</option></select></label>
      <p className="muted small" role="status" aria-live="polite" tabIndex={-1} ref={foundRef}>{searching && d.found(visible.length)}</p>
    </div>}
    {loading || !(panelSettled || error) ? <div className="panel">{d.loading}</div> : error ? <div className="error">{error}</div> : visible.length ? <div className="grid cols-2 page-enter">{visible.map(test => <div className={test.submitted ? "test-card has-works" : "test-card"} key={test.id}><Link className="panel" href={`/tests/${test.id}`}><div className="row"><span className="eyebrow">{distinctTopic(test.topic, test.title)}</span><span className="pill">{t.status[test.status]}</span></div><h3 style={{ marginTop: 16 }}>{test.title}</h3><p className="muted small">{[test.grade_level, languageLabel(test.language), date(test.created_at)].filter(Boolean).join(" · ")}</p><span style={{ color: "var(--wine)", fontWeight: 700 }}>{d.open}</span></Link>{Boolean(test.submitted) && <div className="test-works small"><span>{d.submitted(test.submitted!)}</span>{Boolean(test.to_check) && <Link className="btn to-check" href={`/tests/${test.id}?tab=results`} aria-label={`${d.toCheck(test.to_check!)}. ${test.title}`}>{d.toCheck(test.to_check!)}</Link>}</div>}</div>)}</div> : searching ? <div className="panel soft page-enter"><h3>{d.nothingFound(query.trim().replace(/\s+/g, " "))}</h3><p className="muted">{matches.length ? d.foundInAll(matches.length) : d.nothingFoundText}</p><div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>{matches.length > 0 && <button type="button" className="btn primary" onClick={() => { setFilter("all"); tabsRef.current?.scrollTo({ left: 0 }); foundRef.current?.focus(); }}>{d.showInAll}</button>}<button type="button" className="btn" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>{d.clearSearch}</button></div></div>
      : tests.length > 0 && view !== "all" && view !== "to_check" ? <div className="panel soft empty-state page-enter"><EmptyIllustration /><div><h3>{d.emptyTabs[view].title}</h3><p className="muted">{d.emptyTabs[view].text}</p></div></div>
      : <div className="panel soft empty-state page-enter draw-in"><EmptyIllustration /><div><h3>{d.emptyTitle}</h3><p className="muted">{d.emptyText}</p><div className="without-ai"><Link className="btn primary" href="/create">{d.createFirst}</Link><button type="button" className="btn" aria-describedby="sample-text" aria-disabled={sampleBusy} onClick={() => void createSample()}>{sampleBusy ? d.sampleCreating : d.sample}</button><Link className="btn" href="/help">{t.help.title}</Link></div>
        <p className="sr-only" role="status">{sampleBusy && d.sampleCreating}</p><p id="sample-text" className="muted small" style={{ margin: "14px 0 0" }}>{d.sampleText}</p>{sampleError && <div className="error" role="alert" style={{ marginTop: 14 }}>{sampleError}</div>}</div></div>}
  </div>;
}
