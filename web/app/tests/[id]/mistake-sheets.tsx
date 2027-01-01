"use client";

import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { testLocale } from "@/lib/i18n/config";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { formatDate } from "@/lib/i18n/format";
import { variantLabel } from "@/lib/labels";
import { leftOut, mistakeSheets, sheetKey, sheetName, withoutSheet, type MistakeSheet } from "@/lib/mistake-sheets";
import { WRITING_LINES, mixedChoices } from "@/lib/print-sheet";
import type { SlipWork } from "@/lib/result-slips";
import type { TestRow } from "@/lib/types";
import { useT } from "../../i18n-provider";
import { MathText } from "../../math-text";
import { QuestionBody } from "./print/question-body";
import { PrintDialog } from "./result-slips";

type Props = { test: Pick<TestRow, "title" | "variants" | "language">; load: () => Promise<SlipWork[]> };

/** Opens the sheets on which each student redoes the questions they got wrong. */
export function MistakeSheets(props: Props) {
  const m = useT().mistakeSheets;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return <section className="panel stack">
    <div><button ref={opener} type="button" className="btn" onClick={() => setOpen(true)}>{m.title}</button></div>
    <p className="muted small" style={{ margin: 0 }}>{m.lead}</p>
    {open && <SheetsView {...props} opener={opener} onClose={() => setOpen(false)} />}
  </section>;
}

function SheetsView({ test, load, opener, onClose }: Props & { opener: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const t = useT();
  const m = t.mistakeSheets, p = t.testPage;
  const dialog = useRef<HTMLDivElement>(null);
  const [works, setWorks] = useState<SlipWork[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [withKey, setWithKey] = useState(false);
  const all = useMemo(() => works && mistakeSheets(works, test.variants), [works, test.variants]);
  const sheets = all?.filter(sheet => sheet.tasks.length) ?? [];
  const several = Object.keys(test.variants).length > 1;

  useEffect(() => {
    let current = true;
    setFailed(false);
    load().then(rows => { if (current) setWorks(rows); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [retries]);

  const names = (fits: (sheet: MistakeSheet) => boolean) => [...new Set(all?.filter(fits).map(sheetName))].join(", ");
  const left = leftOut(all ?? []).map(({ variant, numbers }) =>
    `${several ? `${variantLabel(variant, t)}: ` : ""}${numbers.map(number => number === null ? p.journalRemoved : p.question(number)).join(", ")}`).join("; ");
  const noSheet = withoutSheet(all ?? []);
  const clean = names(sheet => sheet.clean && noSheet.includes(sheet)), unscored = names(sheet => sheet.unscored);
  const without = names(sheet => sheet.left.length > 0 && noSheet.includes(sheet));

  return <PrintDialog title={m.title} ready={sheets.length > 0} dialog={dialog} opener={opener} onClose={onClose}>
    {failed ? <div className="error row" role="alert"><span>{p.resultsFailed}</span><button type="button" className="btn" onClick={() => { dialog.current?.focus(); setRetries(retries + 1); }}>{p.refresh}</button></div>
      : !all ? <p role="status">{t.common.loading}</p>
      : !all.length ? <p>{p.noAttempts}</p>
      : <div className="stack no-print">
        {sheets.length > 0 ? <>
          <b role="status">{m.count(sheets.length)}</b>
          <label className="option"><input type="checkbox" checked={withKey} onChange={event => setWithKey(event.target.checked)} />{m.withKey}</label>
          <p className="muted small">{m.oneSided}</p>
          {sheets.some(sheet => sheet.tasks.some(({ question }) => question.type === "dictation" && question.dictation_mode !== "copy")) && <p className="notice small">{m.dictation}</p>}
        </> : <p className="notice" role="status">{m.none}</p>}
        {clean && <p className="notice small">{m.clean(clean)}</p>}
        {unscored && <p className="notice small">{m.unscored(unscored)}</p>}
        {left && <p className="notice small">{m.changed(left)}{without && ` ${m.without(without)}`}</p>}
      </div>}
    {sheets.map(sheet => <Sheet key={sheet.id} sheet={sheet} title={test.title} language={test.language} several={several} />)}
    {withKey && sheets.length > 0 && <SheetsKey sheets={sheets} title={test.title} language={test.language} />}
  </PrintDialog>;
}

/** Read by the student, so it is in the language of the test, like the printed test itself. */
const Sheet = memo(function Sheet({ sheet, title, language, several }: { sheet: MistakeSheet; title: string; language: string; several: boolean }) {
  const locale = testLocale(language);
  const s = dictionaries[locale];
  return <article className="print-sheet" lang={locale}>
    <header className="print-head">
      <div>
        <div className="eyebrow">{s.testPage.mistakesTitle}</div>
        <h2>{sheetName(sheet)}</h2>
        <p>{[title, several && variantLabel(sheet.variant, s), formatDate(locale, sheet.submitted)].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="print-fields"><span>{s.print.date}: <i /></span></div>
    </header>
    <ol className="print-questions">{sheet.tasks.map(({ number, question }) => <li key={question.id} value={number}>
      <QuestionBody question={question} pr={s.print} choices={mixedChoices(question)} />
      {question.type === "problem" && question.unit && <p className="print-hint">{s.math.unitIs(question.unit)}</p>}
      <div className="print-lines">{Array.from({ length: WRITING_LINES[question.type] ?? 2 }, (_, i) => <i key={i} />)}</div>
    </li>)}</ol>
  </article>;
});

function SheetsKey({ sheets, title, language }: { sheets: MistakeSheet[]; title: string; language: string }) {
  const locale = testLocale(language);
  const s = dictionaries[locale];
  return <section className="print-sheet print-key" lang={locale}>
    <h2>{s.print.keyTitle}: {title}</h2>
    {sheetKey(sheets, s.print.letters).map(({ variant, rows }) => <div key={variant}>
      <h3>{s.print.keyFor(variantLabel(variant, s))}</h3>
      <ol>{rows.map(({ number, answers }) => <li key={number} value={number}>{answers.map(({ answer, names }) =>
        <div key={answer}>{answers.length > 1 && `${names.join(", ")}: `}<MathText text={answer} /></div>)}</li>)}</ol>
    </div>)}
  </section>;
}
