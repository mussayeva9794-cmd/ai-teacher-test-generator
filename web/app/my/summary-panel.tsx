import Link from "next/link";
import { useI18n } from "../i18n-provider";
import type { MyAttempt } from "@/lib/my-attempts";
import { mySummary } from "@/lib/my-summary";

/** The student's own results at a glance, above the list of submitted tests. */
export function SummaryPanel({ attempts }: { attempts: MyAttempt[] }) {
  const { t } = useI18n();
  const m = t.my;
  const summary = mySummary(attempts);
  if (!summary) return null;
  const { recent, revisit } = summary;
  return <section className="panel my-summary page-enter" aria-labelledby="my-summary-title">
    <h2 id="my-summary-title">{m.summaryTitle}</h2>
    <dl className="my-figures">
      <div><dt>{m.summarySubmitted}</dt><dd className="metric">{summary.submitted}</dd></div>
      <div><dt>{m.summaryAverage}</dt><dd className="metric">{summary.average}%</dd></div>
      <div><dt>{m.summaryBest}</dt><dd className="metric">{summary.best}%</dd></div>
    </dl>
    {summary.uncounted > 0 && <p className="small muted">{m.summaryUncounted(summary.uncounted)}</p>}
    {summary.capped && <p className="small muted">{m.summaryCapped(summary.submitted)}</p>}
    <div className="my-columns">
      <div><h3>{m.recentTitle}</h3><p className="small muted">{m.recentOrder}</p>
        <ol className="my-results">{recent.map(result => <li key={result.id}><span>{result.title}</span> <b>{result.percentage}%</b><div className="item-bar" aria-hidden="true"><span style={{ width: `${result.percentage}%` }} /></div></li>)}</ol>
      </div>
      {revisit.length > 0 && <div><h3>{m.revisitTitle}</h3><p className="small muted">{m.revisitText}{revisit.some(result => result.href) && ` ${m.revisitAnswers}`}</p>
        <ul className="my-results">{revisit.map(result => <li key={result.id}>{result.href ? <Link href={result.href}>{result.title}</Link> : <span>{result.title}</span>} <b>{result.percentage}%</b></li>)}</ul>
      </div>}
    </div>
  </section>;
}
