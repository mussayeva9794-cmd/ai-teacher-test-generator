"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client";
import { serverMessage } from "@/lib/i18n/server-message";
import { languageLabel, testMeta, variantLabel } from "@/lib/labels";
import { taskKey } from "@/lib/mistakes-test";
import { MAX_QUESTIONS } from "@/lib/question-order";
import { sourceQuestions, sourceTests, toggleTaken, type SourceRow, type TakenQuestion } from "@/lib/take-questions";
import { searchTests, searchWords } from "@/lib/test-filter";
import type { Question, TestRow } from "@/lib/types";
import { MathText } from "../../math-text";
import { useI18n } from "../../i18n-provider";
import { OptionList } from "./paste-questions";

// As in the library: fewer tests are visible at a glance.
const SEARCH_FROM = 5;

type Props = { test: TestRow; variantName: string; taken: TakenQuestion[]; onTaken: (taken: TakenQuestion[]) => void; disabled: boolean; onAdd: (taken: TakenQuestion[]) => void };

/** Copies questions from the teacher's other tests into the open variant. Ticks last until they are added, also across tests. */
export function TakeQuestions({ test, variantName, taken, onTaken, disabled, onAdd }: Props) {
  const { t, date } = useI18n();
  const p = t.take, id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(false);
  const [tests, setTests] = useState<SourceRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [row, setRow] = useState<SourceRow | null>(null);
  const [source, setSource] = useState<TestRow | null>(null);
  const [view, setView] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setError("");
    if (!open || (row ? source : tests)) return;
    let active = true; // an answer for a test the teacher has already left is dropped
    const request = row
      ? api<{ test: TestRow }>(`/api/tests/${row.id}`).then(result => { if (active) setSource(result.test); })
      : api<{ tests: SourceRow[] }>("/api/tests").then(result => { if (active) setTests(result.tests); });
    request.catch(cause => {
      if (active) setError(serverMessage(t, cause instanceof Error ? cause.message : "", row ? p.failed : t.dashboard.loadFailed));
    });
    return () => { active = false; };
  }, [open, row, attempt]);

  // In the middle of the screen, clear of the sticky bar with the message.
  const showHeading = () => { heading.current?.focus({ preventScroll: true }); heading.current?.scrollIntoView({ block: "center" }); };
  useEffect(() => { if (open) showHeading(); }, [open, row, attempt]);
  // Only now is the page long enough to scroll there; a teacher who has moved on is left alone.
  useEffect(() => { if (heading.current && document.activeElement === heading.current) showHeading(); }, [tests, source]);

  const groups = useMemo(() => source ? sourceQuestions(source) : [], [source]);
  const group = groups.find(({ variant }) => variant === (view || variantName)) ?? groups[0];
  const { questions } = test.variants[variantName];
  const present = useMemo(() => new Set(open ? questions.map(taskKey) : []), [open, questions]);
  const chosen = taken.filter(({ key }) => !present.has(key));
  const room = MAX_QUESTIONS - questions.length;
  const full = !room || chosen.length > room;
  const others = tests && sourceTests(tests, test);
  const found = searchTests(others ?? [], query);

  function choose(next: SourceRow | null) { setRow(next); setSource(null); setView(""); }
  function add() {
    onAdd(chosen);
    // The new cards push the panel down.
    requestAnimationFrame(showHeading);
  }
  return <div className="panel stack paste-questions take-questions">
    <button type="button" className="btn" style={{ justifySelf: "start" }} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{p.open}</button>
    <div id={id} hidden={!open}>{open && <div className="stack">
      <p>{p.lead}</p>
      {row && <button type="button" className="btn" style={{ justifySelf: "start" }} onClick={() => choose(null)}>{p.back}</button>}
      <div><h3 ref={heading} tabIndex={-1}>{row ? row.title : p.choose}</h3>{row && <p className="muted small">{testMeta(row)}</p>}</div>
      {row && row.language !== test.language && <p className="notice small">{p.otherLanguage(languageLabel(row.language))}</p>}
      {error ? <><div className="error" role="alert">{error}</div><button type="button" className="btn" style={{ justifySelf: "start" }} onClick={() => setAttempt(attempt + 1)}>{p.retry}</button></>
        : !(row ? source : tests) && <p role="status">{t.common.loading}</p>}
      {!row && others && (others.length ? <>
        {others.length >= SEARCH_FROM && <label className="field">{t.dashboard.search}<input type="search" autoComplete="off" maxLength={120} placeholder={t.dashboard.searchPlaceholder} value={query} onChange={event => setQuery(event.target.value)} /></label>}
        {searchWords(query).length > 0 && <p className="muted small" role="status">{found.length ? t.dashboard.found(found.length) : `${t.dashboard.nothingFound(query.trim())}. ${t.dashboard.nothingFoundText}`}</p>}
        {found.length > 0 && <ul className="take-tests">{found.map(item => {
          const ticked = chosen.filter(({ from }) => from === item.id).length;
          return <li key={item.id}><button type="button" className="option" onClick={() => choose(item)}>
            <span><b>{item.title}</b><span className="muted small">{testMeta(item)} · {date(item.created_at)}</span></span>
            {ticked > 0 && <span className="pill">{p.chosen(ticked)}</span>}{item.status === "archived" && <span className="pill">{t.status.archived}</span>}
          </button></li>;
        })}</ul>}
      </> : <p>{p.empty}</p>)}
      {source && !group && <p>{p.noQuestions}</p>}
      {groups.length > 1 && <div className="tabs">{groups.map(({ variant, items }) => {
        const ticked = items.filter(({ key }) => chosen.some(item => item.key === key)).length;
        return <button type="button" key={variant} className={variant === group.variant ? "active" : ""} aria-pressed={variant === group.variant} onClick={() => setView(variant)}>{variantLabel(variant, t)}{ticked > 0 && <span className="tab-count">{ticked}</span>}</button>;
      })}</div>}
      {group && <ul className="take-list">{group.items.map(item => {
        const { key, question } = item;
        const already = present.has(key);
        return <li key={key}>
          <label className="option"><input type="checkbox" disabled={already} checked={!already && chosen.some(other => other.key === key)} onChange={() => onTaken(toggleTaken(taken, groups.flatMap(({ items }) => items), item))} />
            <span><MathText text={question.question} />{already && <> <span className="pill">{p.present}</span></>}</span></label>
          <Answer question={question} />
        </li>;
      })}</ul>}
      {(group || chosen.length > 0) && <div className="take-add">
        <p role="status" className={full ? "error" : ""}>{p.chosen(chosen.length)}{full && `. ${p.limit(room)}`}</p>
        <button type="button" className="btn primary" disabled={disabled || full || !chosen.length} onClick={add}>{t.paste.add(chosen.length)}</button>
      </div>}
    </div>}</div>
  </div>;
}

/** The options with the right one marked, or the right answer itself for a question without options. */
function Answer({ question: q }: { question: Question }) {
  const { t } = useI18n();
  if (q.options?.length) return <OptionList question={q} t={t} />;
  const lines = q.type === "matching" ? (q.pairs ?? []).map(({ left, right }) => `${left} — ${right}`)
    : q.type === "ordering" ? q.items ?? []
    : q.type === "problem" ? [`${q.formula ?? ""} ${q.unit ?? ""}`, (q.variables ?? []).map(({ name, min, max }) => `${name}: ${min}–${max}`).join("; ")]
    : [q.correct_answer];
  const List = q.type === "ordering" ? "ol" : "ul";
  return <div className="small"><b>{q.type === "problem" ? t.math.formula : t.testPage.correct}</b>
    <List>{lines.filter(line => line.trim()).map(line => <li key={line}><MathText text={line} /></li>)}</List></div>;
}
