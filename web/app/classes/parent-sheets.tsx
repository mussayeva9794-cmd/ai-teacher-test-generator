import { parentSheets, type ParentSheet, type SheetTest } from "@/lib/parent-sheets";
import type { ProgressData } from "@/lib/progress";
import { useI18n } from "../i18n-provider";

/** Paper only: a sheet for each student, to cut apart and hand to the parents. */
export function ParentSheets({ data, className }: { data: ProgressData; className: string }) {
  return <div className="progress-paper">
    {parentSheets(data).map(sheet => <Sheet key={sheet.number} sheet={sheet} className={className} truncated={data.truncated} />)}
  </div>;
}

function Sheet({ sheet, className, truncated }: { sheet: ParentSheet; className: string; truncated?: boolean }) {
  const { t, date } = useI18n();
  const c = t.classes, p = c.parentSheets;
  const { name, tests, average, change } = sheet;
  const score = (test: SheetTest) => test.score === null ? p.missed : test.score === "pending" ? c.progressPending : `${test.score}%`;
  const trend = change && (change.to > change.from ? p.up(change.from, change.to) : change.to < change.from ? p.down(change.from, change.to) : p.same(change.to));

  return <article className="parent-sheet">
    <table>
      <colgroup><col className="sheet-date" /><col /><col className="sheet-score" /><col className="sheet-score" /></colgroup>
      {/* In the table header, so that a long sheet carries the name on every page. */}
      <thead>
        <tr><th className="paper-title" colSpan={4}>
          {name ? <b>{name}</b> : <span className="sheet-line">{p.name}:<i /></span>}
          <small className="sheet-line">
            <span>{[className, p.printed(date(new Date())).replaceAll(" ", "\u00a0"), sheet.numbered && p.number(sheet.number)].filter(Boolean).join(" · ")}</span>
            <span className="sheet-teacher">{p.teacher}:</span><i />
          </small>
        </th></tr>
        <tr><th scope="col">{p.date}</th><th scope="col">{p.test}</th><th scope="col">{p.score}</th><th scope="col">{p.classAverage}</th></tr>
      </thead>
      <tbody>
        {tests.map(test => <tr key={test.id}>
          <td>{date(test.date)}</td>
          <th scope="row">{test.title}</th>
          <td>{score(test)}</td>
          <td>{test.classAverage === null ? "—" : `${test.classAverage}%`}</td>
        </tr>)}
        {/* A row too: below the table it could land on a page of its own, without the name. */}
        <tr className="sheet-end-row"><td colSpan={4}>
          <p><b>{average === null ? p.noScores : p.average(average)}</b>{trend && <>. {trend}.</>}</p>
          {tests.some(test => test.classAverage === null) && <p>{p.fewResults}</p>}
          {truncated && <p>{c.progressTruncated}</p>}
          <p className="sheet-line">{p.comment}:<i />{p.signature}:<i className="sheet-sign" /></p>
        </td></tr>
      </tbody>
    </table>
  </article>;
}
