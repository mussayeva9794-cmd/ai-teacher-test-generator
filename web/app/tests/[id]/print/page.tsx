"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/client";
import type { Question, TestRow, TestVariant } from "@/lib/types";
import { dictionaries, type Dictionary } from "@/lib/i18n/dictionaries";
import { testLocale } from "@/lib/i18n/config";
import { serverMessage } from "@/lib/i18n/server-message";
import { variantLabel } from "@/lib/labels";
import { WRITING_LINES, choiceLabel, matchChoices, rubricRows, scrambledItems } from "@/lib/print-sheet";
import { rubricIsStale } from "@/lib/rubric";
import { withProblemNumbers } from "@/lib/problem";
import { TeacherHeader } from "../../../teacher-nav";
import { useT } from "../../../i18n-provider";
import { MathText } from "../../../math-text";

function correctLabel(question: Question, letters: string) {
  if (question.type === "problem") return question.unit ? `${question.correct_answer} ${question.unit}` : question.correct_answer;
  if (question.type === "matching") {
    const choices = matchChoices(question);
    return (question.pairs || []).map((pair, i) => `${i + 1} — ${choiceLabel(letters, choices.indexOf(pair.right))}`).join(", ");
  }
  if (question.type === "multiple_select") {
    const correct = new Set((question.correct_answers || []).map(answer => answer.trim().toLocaleLowerCase()));
    return (question.options || []).flatMap((option, i) => correct.has(option.trim().toLocaleLowerCase()) ? [`${choiceLabel(letters, i)}) ${option}`] : []).join("; ");
  }
  if (question.type === "ordering") {
    // The key gives, for each printed line, its position in the correct order.
    const items = question.items || [];
    return scrambledItems(question).map(item => String(items.indexOf(item) + 1)).join(", ");
  }
  if (question.options) {
    const at = question.options.findIndex(option => option.trim().toLocaleLowerCase() === question.correct_answer.trim().toLocaleLowerCase());
    return at >= 0 ? `${choiceLabel(letters, at)}) ${question.options[at]}` : question.correct_answer;
  }
  return question.correct_answer;
}

function Sheet({ title, name, variant, s }: { title: string; name: string; variant: TestVariant; s: Dictionary }) {
  const pr = s.print;
  return <section className="print-sheet">
    <header className="print-head"><div><div className="eyebrow">{variantLabel(name, s)}</div><h1>{title}</h1></div><div className="print-fields"><span>{pr.name}: <i /></span><span>{pr.className}: <i /></span><span>{pr.date}: <i /></span></div></header>
    {variant.instructions && <p className="print-instructions">{variant.instructions}</p>}
    <ol className="print-questions">{variant.questions.map(question => <li key={question.id}>
      <p className="print-question"><MathText text={question.question} /></p>
      {question.type === "multiple_choice" && <ul className="print-options">{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> {option}</li>)}</ul>}
      {question.type === "multiple_select" && <><p className="print-hint">{pr.selectAllHint}</p><ul className="print-options">{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> {option}</li>)}</ul></>}
      {question.type === "ordering" && <><p className="print-hint">{pr.orderHint}</p><ul className="print-order">{scrambledItems(question).map((item, i) => <li key={i}><i /> {item}</li>)}</ul></>}
      {question.type === "true_false" && <><p className="print-hint">{pr.trueFalseHint}</p><p className="print-tf">{question.options?.map((option, i) => <span key={i}>{option}</span>)}</p></>}
      {question.type === "matching" && <><p className="print-hint">{pr.matchHint}</p><div className="print-match"><ol>{question.pairs?.map((pair, i) => <li key={i}><b>{i + 1}.</b> {pair.left} <i /></li>)}</ol><ul>{matchChoices(question).map((choice, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> {choice}</li>)}</ul></div></>}
      {question.type === "dictation" && question.dictation_mode === "copy" && <p className="print-copy">{question.correct_answer}</p>}
      {question.type === "essay" && question.criteria?.length ? <p className="print-hint">{question.criteria.map(item => `${item.name} (${s.written.points(item.points)})`).join(" · ")}</p> : null}
      {WRITING_LINES[question.type] && <div className="print-lines">{Array.from({ length: WRITING_LINES[question.type]! }, (_, i) => <i key={i} />)}{question.type === "problem" && question.unit && <p className="print-hint">{s.math.unitIs(question.unit)}</p>}</div>}
    </li>)}</ol>
  </section>;
}

function RubricTable({ variant, s }: { variant: TestVariant; s: Dictionary }) {
  const p = s.testPage;
  const assessment = { ...variant.assessment!, rows: rubricRows(variant) };
  return <table className="print-rubric">
    <caption>{p.rubricTitle(s.labels.assessmentKind[assessment.kind])}</caption>
    <thead><tr><th>{p.rubricCriterion}</th><th>{p.bloomLevel}</th><th>{p.rubricTask}</th><th>{p.rubricDescriptor}</th><th>{p.rubricPoints}</th></tr></thead>
    <tbody>{assessment.rows.map((row, i) => { const level = variant.questions[row.task - 1]?.bloom_level; return <tr key={i}><td>{row.criterion}</td><td>{level ? s.labels.bloom[level] : ""}</td><td>{row.task}</td><td>{row.descriptor}</td><td>{row.points}</td></tr>; })}</tbody>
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
        <div className="row" style={{ flexWrap: "wrap", justifyContent: "flex-end" }}><Link className="btn ghost" href={`/tests/${id}`}>{pr.back}</Link><button className="btn" style={{ marginLeft: "auto" }} disabled={!names.length || word === "busy"} onClick={() => void downloadWord()}>{pr.word}</button><button className="btn primary" disabled={!names.length} onClick={() => window.print()}>{pr.print}</button></div>
        {word === "failed" && <p className="error" role="alert">{pr.wordFailed}</p>}
        {!names.length && <p className="muted small">{pr.chooseVariant}</p>}
        {names.some(name => test.variants[name].assessment && rubricIsStale(test.variants[name])) && <p className="notice small" role="status">{t.testPage.rubricStale}</p>}
      </div>}
    </div>
    {test && names.map(name => <Sheet key={name} title={test.title} name={name} variant={printed(name)} s={sheet} />)}
    {test && withKey && names.length > 0 && <section className="print-sheet print-key"><h1>{sheet.print.keyTitle}: {test.title}</h1>{names.map(name => <div key={name} className="print-key-block"><h2>{sheet.print.keyFor(variantLabel(name, sheet))}</h2><ol>{printed(name).questions.map(question => <li key={question.id}>{correctLabel(question, sheet.print.letters)}</li>)}</ol>{test.variants[name].assessment && <RubricTable variant={test.variants[name]} s={sheet} />}</div>)}</section>}
  </div>;
}
