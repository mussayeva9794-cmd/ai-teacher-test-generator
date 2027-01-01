"use client";

import { useId, useMemo } from "react";
import { compareClasses, MIN_ANSWERS, noticeable, type ComparedQuestion } from "@/lib/class-compare";
import { questionTitle } from "@/lib/class-report";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { MathText } from "../../math-text";

/** So many of the biggest differences stand open; the full list has them all. */
const SHOWN = 5;
type Input = Parameters<typeof compareClasses>;

/** Classes that took the test side by side: what to go over again, and with whom. Nothing for a test of one class. */
export function ClassCompare({ t, variants, attempts, links, classes, failed }: { t: Dictionary; variants: Input[0]; attempts: Input[1]; links: Input[2]; classes: Input[3]; failed: string }) {
  const c = t.classCompare, p = t.testPage;
  const titleId = useId();
  const data = useMemo(() => compareClasses(variants, attempts, links, classes), [variants, attempts, links, classes]);
  // Without the names of the classes there is nothing to compare, and the teacher should know why.
  if (!data) return failed && new Set(links.flatMap(link => link.class_id ?? [])).size > 1 ? <p className="muted small">{c.title}: {failed}</p> : null;
  const list = (questions: ComparedQuestion[]) => questions.map((question, i) => <div className="item-stat" key={i}>
    <b>{questionTitle(question, t)}</b>
    <p>{question.text ? <MathText text={question.text} /> : <i className="muted">{p.itemNoText}</i>}</p>
    <ul>{question.classes.map(row => <li key={row.id}>{row.name}: <b>{row.percent === null ? p.heatPending : `${row.percent}%`}</b>{row.few && row.percent !== null && <span className="muted small"> ({c.few(row.graded, row.taken)})</span>}</li>)}</ul>
    {question.repeat.length > 0 && <p><b>{c.repeat}</b> {question.repeat.join(", ")}</p>}
  </div>);
  return <section className="stack class-compare" aria-labelledby={titleId}>
    <h3 id={titleId}>{c.title}</h3>
    <table>
      <thead><tr><th scope="col">{c.name}</th><th scope="col">{c.works}</th><th scope="col">{p.average}</th></tr></thead>
      <tbody>{data.classes.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.works}{row.checked < row.works && <span className="muted small">{c.checked(row.checked)}</span>}</td><td>{row.average === null ? p.awaitingReview : <b>{row.average}%</b>}</td></tr>)}</tbody>
    </table>
    {data.outside > 0 && <p className="muted small">{c.outside(data.outside)}</p>}
    {data.apart && <p className="notice small">{data.questions.length ? c.apart : c.nothingShared}</p>}
    {data.questions.length > 0 && <>
      {data.differ.length > 0 && <div><h4>{c.differ}</h4>{list(data.differ.slice(0, SHOWN))}{data.differ.length > SHOWN && <p className="muted small">{c.more(SHOWN, data.differ.length)}</p>}</div>}
      {!data.differ.length && <p>{data.judged ? c.same : c.tooFew(MIN_ANSWERS)}</p>}
      {data.everywhere.length > 0 && <div><h4>{c.everywhere(data.everywhere.some(question => question.classes.length < data.classes.length))}</h4>{list(data.everywhere)}</div>}
      <details><summary>{c.all(data.questions.length)}</summary>{data.judged && <p className="muted small">{c.rule(MIN_ANSWERS, Math.ceil(noticeable(25, 25, 2)))}</p>}{list(data.questions)}</details>
    </>}
  </section>;
}
