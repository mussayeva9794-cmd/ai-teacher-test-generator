"use client";

import { Fragment, useMemo, useRef, useState, type ComponentProps } from "react";
import { analyzeVariant, type AnalyticsAttempt, type HeatCell } from "@/lib/analytics";
import { boardItems, type BoardItem } from "@/lib/board-review";
import { variantLabel } from "@/lib/labels";
import { mathPlain } from "@/lib/math-parts";
import { mistakeCounts, mistakeQuestions, type QuestionRef } from "@/lib/mistakes-test";
import { MAX_QUESTIONS } from "@/lib/question-order";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { MathText } from "../../math-text";
import { BoardReview } from "./board-review";
import { ItemAnalysis } from "./item-analysis";
import { TopicGroups } from "./topic-groups";

const pct = (value: number) => Math.round(value * 100);
const tone = (value: HeatCell) => value === "absent" ? "none" : value === null ? "pending" : value >= 1 ? "right" : value > 0 ? "partly" : "wrong";
// A class average is coloured by how well the class did, not by any score above zero.
const averageTone = (value: number | null) => value === null ? "pending" : value >= 0.9 ? "right" : value < 0.4 ? "wrong" : "partly";

/** How many of the questions with mistakes, given hardest first, go into a new test. */
export function MistakesPicker({ p, mistakes, count, onCount, pooled, busy, onCreate }: { p: Dictionary["testPage"]; mistakes: QuestionRef[]; count: number; onCount: (count: number) => void; pooled: boolean; busy: boolean; onCreate: (questions: QuestionRef[]) => void }) {
  const counts = mistakeCounts(mistakes.length);
  // Zero stands for all of them, also when there are no more than the number chosen.
  const size = counts.includes(count) ? count : 0;
  const chosen = mistakes.slice(0, size || MAX_QUESTIONS);
  return <div>
    <div className="row" style={{ alignItems: "end", flexWrap: "wrap", justifyContent: "start" }}>
      {counts.length > 0 && <label className="field">{p.mistakesCount}<select value={size} onChange={event => onCount(Number(event.target.value))}>{counts.map(value => <option key={value} value={value}>{value}</option>)}<option value={0}>{p.mistakesAll(Math.min(mistakes.length, MAX_QUESTIONS), mistakes.length)}</option></select></label>}
      <button type="button" className="btn" disabled={busy} onClick={() => onCreate(chosen)}>{p.mistakesCreate}</button>
    </div>
    <p className="muted small" style={{ margin: "8px 0 0" }}>{p.mistakesLead(pooled)}{!counts.length && ` ${p.mistakesTotal(chosen.length)}`}</p>
  </div>;
}

/** Heat map and question breakdown for one variant of a test; above them, for all variants together, topics to repeat and a new test from the mistakes. */
export function ClassAnalytics({ t, test, attempts, links, load, busy, onMistakesTest }: ComponentProps<typeof ItemAnalysis> & { t: Dictionary; attempts: AnalyticsAttempt[]; busy: boolean; onMistakesTest: (questions: QuestionRef[]) => void }) {
  const p = t.testPage;
  const variants = Object.keys(test.variants).filter(name => attempts.some(attempt => attempt.variant_name === name));
  const [variant, setVariant] = useState(variants[0] || "");
  const [onBoard, setOnBoard] = useState<BoardItem[] | null>(null);
  const boardButton = useRef<HTMLButtonElement>(null);
  const data = useMemo(() => variant ? analyzeVariant(variant, attempts, test.variants[variant]?.questions || []) : null, [variant, attempts, test]);
  const board = useMemo(() => data ? boardItems(data, test.variants[variant]?.questions || [], attempts) : [], [data, variant, attempts, test]);
  const mistakes = useMemo(() => mistakeQuestions(test.variants, attempts), [test.variants, attempts]);
  const [count, setCount] = useState(10);
  // By its key it stays the same when the variant on the screen has no works for a moment, so that a printout under way is not lost.
  const items = variants.length > 0 && <ItemAnalysis key="items" test={test} links={links} load={load} />;
  const tabs = <div className="tabs">{variants.map(name => <button key={name} className={name === variant ? "active" : ""} onClick={() => setVariant(name)}>{variantLabel(name, t)}</button>)}</div>;
  // The tabs lead to the variants that do have works, even to a single one.
  if (!data || !data.attempts) return <div className="stack analytics">{variants.length > 0 && tabs}<p className="muted">{p.analyticsNone}</p>{items}</div>;
  const hardestFirst = [...data.questions].sort((a, b) => (a.average ?? 2) - (b.average ?? 2));
  const cellText = (value: HeatCell) => value === "absent" ? p.heatAbsent : value === null ? p.heatPending : `${pct(value)}%`;
  return <div className="stack analytics">
    <TopicGroups t={t} test={test} attempts={attempts} />
    {mistakes.length > 0 && <MistakesPicker p={p} mistakes={mistakes} count={count} onCount={setCount} pooled={Object.keys(test.variants).length > 1} busy={busy} onCreate={onMistakesTest} />}
    {variants.length > 1 && tabs}
    <p className="muted small" style={{ margin: 0 }}>{p.analyticsLead}</p>
    {board.length > 0 && <button type="button" className="btn primary" style={{ justifySelf: "start" }} ref={boardButton} onClick={() => setOnBoard(board)}>{p.boardOpen}</button>}
    <div className="heat-scroll" tabIndex={0} aria-label={p.analytics}>
      <table className="heatmap">
        <thead><tr><th scope="col">{p.heatStudent}</th>{data.questions.map(question => <th scope="col" key={question.id} title={mathPlain(question.text) ?? question.text}>{question.number}</th>)}<th scope="col">{p.heatTotal}</th></tr></thead>
        <tbody>
          {data.rows.map(row => <tr key={row.attemptId}><th scope="row">{row.student}{row.email && <span className="student-email muted small">{row.email}</span>}</th>{row.cells.map((cell, i) => <td key={i} className={`heat-${tone(cell)}`} title={p.heatCell(row.student, data.questions[i].number, cellText(cell))}><span className="sr-only">{cellText(cell)}</span></td>)}<td className="heat-total">{row.total === null ? "—" : `${pct(row.total)}%`}</td></tr>)}
          <tr className="heat-average"><th scope="row">%</th>{data.questions.map(question => <td key={question.id} className={`heat-${averageTone(question.average)}`}>{question.average === null ? "—" : pct(question.average)}</td>)}<td /></tr>
        </tbody>
      </table>
    </div>
    <div className="heat-legend small muted" aria-hidden="true"><span><i className="heat-right" />{p.legendRight}</span><span><i className="heat-partly" />{p.legendPartly}</span><span><i className="heat-wrong" />{p.legendWrong}</span><span><i className="heat-pending" />{p.legendPending}</span></div>
    {items}
    <h3 style={{ margin: "12px 0 0" }}>{p.itemsTitle}</h3>
    {onBoard && <BoardReview t={t} items={onBoard} variant={variants.length > 1 ? variantLabel(variant, t) : ""} opener={boardButton} onClose={() => setOnBoard(null)} />}
    <p className="muted small" style={{ margin: 0 }}>{p.itemsLead}</p>
    {hardestFirst.map(question => <div className={`item-stat level-${question.level || "none"}`} key={question.id}>
      <div className="row"><b>{p.question(question.number)}</b>{question.level === "hard" ? <span className="pill">{p.levelHard}</span> : question.level === "easy" ? <span className="pill soft">{p.levelEasy}</span> : null}</div>
      <p style={{ margin: "4px 0" }}>{question.text ? <MathText text={question.text} /> : <i className="muted">{p.itemNoText}</i>}</p>
      <div className="item-bar" aria-hidden="true"><span style={{ width: `${question.average === null ? 0 : pct(question.average)}%` }} /></div>
      <p className="small muted" style={{ margin: "6px 0 0" }}>{question.average === null ? p.heatPending : p.itemSolved(pct(question.average), question.graded)}{question.unanswered ? ` · ${p.itemUnanswered(question.unanswered)}` : ""}</p>
      {question.wrongAnswers.length > 0 && <p className="small" style={{ margin: "4px 0 0" }}>{p.itemWrong} {question.wrongAnswers.map((item, i) => <Fragment key={item.answer}>{i > 0 && ", "}«<MathText text={item.answer} />» × {item.count}</Fragment>)}</p>}
    </div>)}
  </div>;
}
