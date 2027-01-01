"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { formatDate } from "@/lib/i18n/format";
import { hardestItems, itemCsv, itemFooter, itemHeading, itemNotes, itemTables, itemText, itemTotals, type ItemTable } from "@/lib/item-analysis";
import { progressFileName, progressPages } from "@/lib/progress-export";
import { shorten } from "@/lib/result-slips";
import type { TestRow } from "@/lib/types";
import { usePaper } from "../../classes/class-progress";
import { useI18n } from "../../i18n-provider";
import { MathText } from "../../math-text";

type Input = Parameters<typeof itemTables>;
type Props = { test: Pick<TestRow, "title" | "variants">; attempts: Input[1]; links: Input[2]; classes: Input[3] };

/** Takes the table of points out of the site: a file for Excel and a sheet for the school's report. */
export function ItemAnalysis({ test, attempts, links, classes }: Props) {
  const { t, date } = useI18n();
  const { printing, print } = usePaper<"items">();
  const [failed, setFailed] = useState(false);
  const tables = () => itemTables(test.variants, attempts, links, classes, t);

  function download() {
    setFailed(false);
    try {
      const url = URL.createObjectURL(new Blob([itemCsv(tables(), test.title, t, date)], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = progressFileName(t.itemAnalysis.title, test.title, formatDate("ru", new Date())); anchor.click();
      // Phones may start reading the file a little later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { setFailed(true); }
  }

  return <section className="stack" aria-label={t.itemAnalysis.title}>
    <p className="muted small" style={{ margin: 0 }}><b>{t.itemAnalysis.title}.</b> {t.itemAnalysis.lead}</p>
    <div className="row progress-actions">
      <button type="button" className="btn" onClick={download}>{t.classes.progressExport}</button>
      <button type="button" className="btn" onClick={() => print("items")}>{t.print.title}</button>
    </div>
    {failed && <div className="error small" role="alert">{t.classes.progressExportFailed}</div>}
    {printing && createPortal(<div className="progress-paper item-paper">{tables().map(table => <ItemPaper key={table.key} title={test.title} table={table} />)}</div>, document.body)}
  </section>;
}

/** One class and variant on A4 landscape: up to 30 questions across, the rest in further tables; the header rows repeat on every page. */
function ItemPaper({ title, table }: { title: string; table: ItemTable }) {
  const { t, date } = useI18n();
  const p = t.testPage;
  const pages = progressPages(table.columns.length, 30);
  const hardest = hardestItems(table);
  return pages.map((places, page) => {
    const last = page === pages.length - 1;
    const columns = places.map(i => table.columns[i]);
    return <section key={page}>
      <table>
        <colgroup><col />{columns.map(({ id }) => <col key={id} style={{ width: `${Math.min(14, 200 / columns.length)}mm` }} />)}{last && <><col className="item-points" /><col className="item-percent" /></>}</colgroup>
        <thead>
          <tr><th className="paper-title" colSpan={columns.length + (last ? 3 : 1)}><b>{title}</b> · {t.itemAnalysis.title} · {itemHeading(table, t, date)}</th></tr>
          <tr><th scope="col">{p.heatStudent}</th>{columns.map(({ id, number }) => <th scope="col" key={id}>{number}</th>)}{last && <><th scope="col">{p.rubricPoints}</th><th scope="col">%</th></>}</tr>
          <tr><th scope="row">{t.markList.maxPoints}</th>{columns.map(({ id, max }) => <td key={id}>{max}</td>)}{last && <><td /><td /></>}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, i) => {
            const [earned, max, percent] = itemTotals(row);
            return <tr key={row.key}><th scope="row">{i + 1}. {row.name}</th>{places.map(place => <td key={place}>{itemText(row.cells[place])}</td>)}{last && <><td>{row.earned === null ? earned : `${earned} / ${max}`}</td><td>{percent}</td></>}</tr>;
          })}
          {itemFooter(table, t).map(([name, cells], i) => <tr className="item-class" key={name}><th scope="row">{name}</th>{places.map(place => <td key={place}>{cells[place]}</td>)}{last && <><td /><td>{i === 2 && itemText(table.average)}</td></>}</tr>)}
        </tbody>
      </table>
      {last && <>
        {itemNotes(table, t).map(note => <p key={note}>{note}</p>)}
        {hardest.length > 0 && <div><p><b>{t.classReport.worst}</b></p>{hardest.map(({ id, number, percent, text, topic }) => <p key={id}><b>{p.question(number)} ({percent}%)</b> {text ? <MathText text={shorten(text, 120)} /> : p.itemNoText}{topic && ` (${topic})`}</p>)}</div>}
      </>}
    </section>;
  });
}
