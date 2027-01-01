"use client";

import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/client";
import type { TestRow, TestVariant } from "@/lib/types";
import { dictionaries, type Dictionary } from "@/lib/i18n/dictionaries";
import { testLocale } from "@/lib/i18n/config";
import { serverMessage } from "@/lib/i18n/server-message";
import { variantLabel } from "@/lib/labels";
import { mathParts } from "@/lib/math-parts";
import { WRITING_LINES, answerRow, choiceLabel, correctLabel, hasAnswerSheet, matchChoices, rubricRows, scrambledItems, sheetPages } from "@/lib/print-sheet";
import { rubricIsStale } from "@/lib/rubric";
import { withProblemNumbers } from "@/lib/problem";
import { TeacherHeader } from "../../../teacher-nav";
import { useT } from "../../../i18n-provider";
import { MathText } from "../../../math-text";
import { Fields } from "./fields";

/** Two columns, or one when a formula that cannot break into lines may not fit in half a page. */
const columns = (name: string, texts: string[] = []) =>
  texts.some(text => mathParts(text).some((part, i) => i % 2 && part.replace(/\\[A-Za-z]+/g, "x").replace(/[{}^_\s]/g, "").length > 24)) ? `${name} print-wide` : name;

/** With an answer sheet (`reusable`) nothing is written on the questions, so another class can use them again. */
function Sheet({ title, name, variant, s, reusable }: { title: string; name: string; variant: TestVariant; s: Dictionary; reusable: boolean }) {
  const pr = s.print;
  return <section className="print-sheet">
    <header className="print-head"><div><div className="eyebrow">{variantLabel(name, s)}</div><h1>{title}</h1></div>{reusable ? <p className="print-reuse">{pr.reuseHint}</p> : <Fields pr={pr} />}</header>
    {variant.instructions && <p className="print-instructions"><MathText text={variant.instructions} /></p>}
    <ol className="print-questions">{variant.questions.map(question => <li key={question.id}>
      <p className="print-question"><MathText text={question.question} /></p>
      {question.type === "multiple_choice" && <ul className={columns("print-options", question.options)}>{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={option} /></li>)}</ul>}
      {question.type === "multiple_select" && <><p className="print-hint">{reusable ? pr.selectAllSheetHint : pr.selectAllHint}</p><ul className={columns("print-options", question.options)}>{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={option} /></li>)}</ul></>}
      {question.type === "ordering" && <><p className="print-hint">{reusable ? pr.orderSheetHint : pr.orderHint}</p><ul className="print-order">{scrambledItems(question).map((item, i) => <li key={i}>{reusable ? <b>{choiceLabel(pr.letters, i)})</b> : <i />} <MathText text={item} /></li>)}</ul></>}
      {question.type === "true_false" && <>{!reusable && <p className="print-hint">{pr.trueFalseHint}</p>}<p className="print-tf">{question.options?.map((option, i) => <span key={i}>{option}</span>)}</p></>}
      {question.type === "matching" && <><p className="print-hint">{reusable ? pr.matchSheetHint : pr.matchHint}</p><div className={columns("print-match", question.pairs?.flatMap(pair => [pair.left, pair.right]))}><ol>{question.pairs?.map((pair, i) => <li key={i}><b>{i + 1}.</b> <span><MathText text={pair.left} /></span> {!reusable && <i />}</li>)}</ol><ul>{matchChoices(question).map((choice, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={choice} /></li>)}</ul></div></>}
      {question.type === "dictation" && question.dictation_mode === "copy" && <p className="print-copy">{question.correct_answer}</p>}
      {question.type === "essay" && question.criteria?.length ? <p className="print-hint">{question.criteria.map(item => `${item.name} (${s.written.points(item.points)})`).join(" · ")}</p> : null}
      {WRITING_LINES[question.type] && <div className="print-lines">{!reusable && Array.from({ length: WRITING_LINES[question.type]! }, (_, i) => <i key={i} />)}{question.type === "problem" && question.unit && <p className="print-hint">{s.math.unitIs(question.unit)}</p>}</div>}
    </li>)}</ol>
  </section>;
}

/** All answers of one variant, normally on one page. The key (`filled`) keeps the same places, so the two can be laid side by side. */
function AnswerSheet({ title, name, variant, s, filled = false }: { title: string; name: string; variant: TestVariant; s: Dictionary; filled?: boolean }) {
  const pr = s.print;
  const rows = variant.questions.map(question => answerRow(question, pr.letters));
  const hint = [rows.some(row => row.kind === "choice") && pr.markHint, rows.some(row => row.kind === "cells" || row.kind === "line") && pr.writeHint, variant.questions.some(question => question.type === "problem") && pr.workingHint].filter(Boolean).join(" ");
  return <>{sheetPages(rows).map(page => <section key={page[0]} className={`print-sheet answer-sheet${filled ? " answer-key" : ""}`}>
    <header className="print-head"><div><div className="eyebrow">{(filled ? pr.sheetKeyFor : pr.sheetFor)(variantLabel(name, s))}</div><h1>{title}</h1></div><Fields pr={pr} /></header>
    <p className="answer-hint">{filled ? pr.sheetKeyHint : hint}</p>
    <ol>{page.map(n => { const row = rows[n]; return <li key={variant.questions[n].id}><b>{n + 1}</b><div>
      {row.kind === "choice" && row.labels.map((label, i) => <span key={i}>{label} <i>{filled && row.marked.includes(i) && <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1 9 9M9 1 1 9" /></svg>}</i></span>)}
      {row.kind === "cells" && row.labels.map((label, i) => <span key={i}>{label} <i className="wide">{filled && row.values[i]}</i></span>)}
      {row.kind === "line" && Array.from({ length: row.lines }, (_, i) => <span className="line" key={i}><i />{row.unit}</span>)}
      {filled && row.kind === "line" && <em style={{ WebkitLineClamp: row.lines * 2 }}><MathText text={row.answer} /></em>}
      {row.kind === "separate" && <small>{pr.answerApart}</small>}
      {filled && row.kind === "choice" && !row.marked.length && <small><MathText text={variant.questions[n].correct_answer} /></small>}
    </div></li>; })}</ol>
  </section>)}</>;
}

function RubricTable({ variant, s }: { variant: TestVariant; s: Dictionary }) {
  const p = s.testPage;
  const assessment = { ...variant.assessment!, rows: rubricRows(variant) };
  return <table className="print-rubric">
    <caption>{p.rubricTitle(s.labels.assessmentKind[assessment.kind])}</caption>
    <thead><tr><th>{p.rubricCriterion}</th><th>{p.bloomLevel}</th><th>{p.rubricTask}</th><th>{p.rubricDescriptor}</th><th>{p.rubricPoints}</th></tr></thead>
    <tbody>{assessment.rows.map((row, i) => { const level = variant.questions[row.task - 1]?.bloom_level; return <tr key={i}><td><MathText text={row.criterion} /></td><td>{level ? s.labels.bloom[level] : ""}</td><td>{row.task}</td><td><MathText text={row.descriptor} /></td><td>{row.points}</td></tr>; })}</tbody>
    <tfoot><tr><td colSpan={4}>{p.rubricTotal(assessment.rows.reduce((sum, row) => sum + row.points, 0))}</td><td /></tr></tfoot>
  </table>;
}

export default function PrintPage() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const pr = t.print;
  const [test, setTest] = useState<TestRow | null>(null);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<string[]>(["Variant A"]);
  const [withKey, setWithKey] = useState(true);
  const [withSheet, setWithSheet] = useState(false);
  const [word, setWord] = useState<"" | "busy" | "failed">("");

  useEffect(() => {
    api<{ test: TestRow }>(`/api/tests/${id}`)
      .then(result => setTest(result.test))
      .catch(cause => setError(serverMessage(t, cause instanceof Error ? cause.message : "", t.testPage.loadFailed)));
  }, [id]);

  const sheet = test ? dictionaries[testLocale(test.language)] : t;
  // One set of numbers per printed variant, so the sheet and its key agree.
  const printed = (name: string) => withProblemNumbers(test!.variants[name], `print:${name}`);
  const names = test ? Object.keys(test.variants).filter(name => chosen.includes(name)) : [];
  const sheetNames = names.filter(name => hasAnswerSheet(test!.variants[name]));
  async function downloadWord() {
    setWord("busy");
    try {
      const { wordFile, wordFileName } = await import("@/lib/word-file");
      const sheets = names.map(name => ({ name, variant: printed(name), answers: withKey ? printed(name).questions.map(question => correctLabel(question, sheet.print.letters)) : null }));
      const url = URL.createObjectURL(wordFile(test!.title, sheets, testLocale(test!.language)));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = wordFileName(test!.title, withKey ? sheet.print.keyTitle : ""); anchor.click();
      // Phones may start reading the file a little later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setWord("");
    } catch { setWord("failed"); }
  }
  return <div className="wrap print-page">
    <div className="no-print"><TeacherHeader current="tests" />
      <section className="page-head"><div className="eyebrow">{pr.title}</div><h1>{test?.title || pr.title}</h1><p className="muted">{pr.lead}</p></section>
      {!test ? <div className="panel">{error || t.testPage.loading}</div> : <div className="panel stack" style={{ marginBottom: 24 }}>
        <div className="eyebrow">{pr.variants}</div>
        <div className="row print-choices">{Object.keys(test.variants).map(name => <label className="option" key={name}><input type="checkbox" checked={chosen.includes(name)} onChange={e => setChosen(current => e.target.checked ? [...current, name] : current.filter(item => item !== name))} />{variantLabel(name, t)}</label>)}</div>
        <label className="option"><input type="checkbox" checked={withKey} onChange={e => setWithKey(e.target.checked)} />{pr.answerKey}</label>
        {sheetNames.length > 0 && <label className="option"><input type="checkbox" checked={withSheet} onChange={e => setWithSheet(e.target.checked)} />{pr.answerSheet}</label>}
        {withSheet && sheetNames.length > 0 && <p className="muted small" role="status">{pr.oneSidedNote}</p>}
        <div className="row" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}><Link className="btn ghost" href={`/tests/${id}`}>{pr.back}</Link><Link className="btn" style={{ marginLeft: "auto" }} href={`/tests/${id}/print/cards`}>{t.cards.open}</Link><Link className="btn" href={`/tests/${id}/print/crossword`}>{t.crossword.open}</Link><button className="btn" disabled={!names.length || word === "busy"} onClick={() => void downloadWord()}>{pr.word}</button><button className="btn primary" disabled={!names.length} onClick={() => window.print()}>{pr.print}</button></div>
        {word === "failed" && <p className="error" role="alert">{pr.wordFailed}</p>}
        {!names.length && <p className="muted small">{pr.chooseVariant}</p>}
        {names.some(name => test.variants[name].assessment && rubricIsStale(test.variants[name])) && <p className="notice small" role="status">{t.testPage.rubricStale}</p>}
      </div>}
    </div>
    {test && names.map(name => { const reusable = withSheet && sheetNames.includes(name); return <Fragment key={name}>
      <Sheet title={test.title} name={name} variant={printed(name)} s={sheet} reusable={reusable} />
      {reusable && <AnswerSheet title={test.title} name={name} variant={printed(name)} s={sheet} />}
    </Fragment>; })}
    {test && withKey && names.length > 0 && <section className="print-sheet print-key"><h1>{sheet.print.keyTitle}: {test.title}</h1>{names.map(name => <div key={name} className="print-key-block"><h2>{sheet.print.keyFor(variantLabel(name, sheet))}</h2><ol>{printed(name).questions.map(question => <li key={question.id}><MathText text={correctLabel(question, sheet.print.letters)} /></li>)}</ol>{test.variants[name].assessment && <RubricTable variant={test.variants[name]} s={sheet} />}</div>)}</section>}
    {test && withKey && withSheet && sheetNames.map(name => <AnswerSheet key={name} title={test.title} name={name} variant={printed(name)} s={sheet} filled />)}
  </div>;
}
