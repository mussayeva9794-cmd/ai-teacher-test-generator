"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { EmptyIllustration } from "../illustrations";
import { InstallHint } from "../install-hint";
import { TeacherHeader } from "../teacher-nav";
import { distinctTopic, languageLabel } from "@/lib/labels";
import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/supabase";
import { api } from "@/lib/client";
import type { TestRow } from "@/lib/types";
import { searchTests, searchWords, sortTests, type TestFilter, type TestSort } from "@/lib/test-filter";
import { serverMessage } from "@/lib/i18n/server-message";
import { useI18n } from "../i18n-provider";

// Below this many tests the whole library is visible at a glance.
const SEARCH_FROM = 5;

export default function Dashboard() {
  const router = useRouter();
  const { t, intl, date } = useI18n();
  const d = t.dashboard;
  const [tests, setTests] = useState<TestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [teacherOnly, setTeacherOnly] = useState(false);
  const [filter, setFilter] = useState<TestFilter>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TestSort>("newest");
  const searchRef = useRef<HTMLInputElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const foundRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let active = true;
    browserClient().auth.getSession().then(({ data }) => {
      if (!data.session) { router.replace("/login?next=/dashboard"); return; }
      api<{ tests: TestRow[] }>("/api/tests").then(result => { if (active) setTests(result.tests); })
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
    });
    return () => { active = false; };
  }, [router]);

  const searching = searchWords(query).length > 0;
  const matches = searchTests(tests, query);
  const visible = sortTests(matches.filter(test => filter === "all" || test.status === filter), sort, intl);
  // Tab counts are the size of the library, not of the search result.
  const count = (value: string) => value === "all" ? tests.length : tests.filter(test => test.status === value).length;
  return <div className="wrap"><TeacherHeader current="tests" limited={teacherOnly} /><InstallHint />
    <section className="page-head"><div className="eyebrow">{d.eyebrow}</div><h1>{d.title}</h1><p className="muted">{d.lead}</p></section>
    {!teacherOnly && <div className="toolbar"><div className="tabs" ref={tabsRef}>{([["all",d.filterAll],["draft",d.filterDraft],["published",d.filterPublished],["archived",d.filterArchived]] as [TestFilter, string][]).map(([value,label]) => <button key={value} className={filter === value ? "active" : ""} onClick={() => setFilter(value)}>{label}{!loading && <span className="tab-count">{count(value)}</span>}</button>)}</div><Link className="btn primary" href="/create">{d.create}</Link></div>}
    {tests.length >= SEARCH_FROM && <div className="library-tools" role="search">
      <label className="field">{d.search}<input ref={searchRef} type="search" autoComplete="off" enterKeyHint="search" maxLength={120} placeholder={d.searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="field">{d.sort}<select value={sort} onChange={event => setSort(event.target.value as TestSort)}><option value="newest">{d.sortNewest}</option><option value="oldest">{d.sortOldest}</option><option value="title">{d.sortTitle}</option></select></label>
      <p className="muted small" role="status" aria-live="polite" tabIndex={-1} ref={foundRef}>{searching && d.found(visible.length)}</p>
    </div>}
    {loading ? <div className="panel">{d.loading}</div> : error ? <div className="error">{error}</div> : visible.length ? <div className="grid cols-2 page-enter">{visible.map(test => <Link className="panel" href={`/tests/${test.id}`} key={test.id}><div className="row"><span className="eyebrow">{distinctTopic(test.topic, test.title)}</span><span className="pill">{t.status[test.status]}</span></div><h3 style={{ marginTop: 16 }}>{test.title}</h3><p className="muted small">{[test.grade_level, languageLabel(test.language), date(test.created_at)].filter(Boolean).join(" · ")}</p><span style={{ color: "var(--wine)", fontWeight: 700 }}>{d.open}</span></Link>)}</div> : searching ? <div className="panel soft page-enter"><h3>{d.nothingFound(query.trim().replace(/\s+/g, " "))}</h3><p className="muted">{matches.length ? d.foundInAll(matches.length) : d.nothingFoundText}</p><div className="row" style={{ justifyContent: "flex-start", flexWrap: "wrap" }}>{matches.length > 0 && <button type="button" className="btn primary" onClick={() => { setFilter("all"); tabsRef.current?.scrollTo({ left: 0 }); foundRef.current?.focus(); }}>{d.showInAll}</button>}<button type="button" className="btn" onClick={() => { setQuery(""); searchRef.current?.focus(); }}>{d.clearSearch}</button></div></div>
      : tests.length > 0 && filter !== "all" ? <div className="panel soft empty-state page-enter"><EmptyIllustration /><div><h3>{d.emptyTabs[filter].title}</h3><p className="muted">{d.emptyTabs[filter].text}</p></div></div>
      : <div className="panel soft empty-state page-enter draw-in"><EmptyIllustration /><div><h3>{d.emptyTitle}</h3><p className="muted">{d.emptyText}</p><Link className="btn primary" href="/create">{d.createFirst}</Link></div></div>}
  </div>;
}
