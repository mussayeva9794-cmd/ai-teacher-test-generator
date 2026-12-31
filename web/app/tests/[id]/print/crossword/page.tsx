"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/client";
import { MIN_WORDS, buildCrossword, crosswordWords, type Crossword } from "@/lib/crossword";
import type { TestRow } from "@/lib/types";
import { dictionaries, type Dictionary } from "@/lib/i18n/dictionaries";
import { testLocale } from "@/lib/i18n/config";
import { serverMessage } from "@/lib/i18n/server-message";
import { TeacherHeader } from "../../../../teacher-nav";
import { useT } from "../../../../i18n-provider";
import { Fields } from "../fields";

const CELL = 30;

/** Drawn as lines and text only, because browsers leave out backgrounds when printing. */
function Grid({ crossword: { rows, cols, placed }, filled, label }: { crossword: Crossword; filled: boolean; label: string }) {
  const cells = new Map(placed.flatMap(({ word, row, col, down }) => [...word].map((letter, i) => {
    const [x, y] = down ? [col, row + i] : [col + i, row];
    return [`${x}-${y}`, { x: x * CELL, y: y * CELL, letter }] as const;
  })));
  return <svg className="crossword-grid" role="img" aria-label={label} viewBox={`-1 -1 ${cols * CELL + 2} ${rows * CELL + 2}`} style={{ maxWidth: `${cols * 9}mm` }}>
    {[...cells].map(([key, { x, y, letter }]) => <g key={key}><rect x={x} y={y} width={CELL} height={CELL} />{filled && <text className="letter" x={x + CELL / 2 + 2} y={y + 24}>{letter}</text>}</g>)}
    {placed.map(({ word, row, col, number }) => <text key={word} x={col * CELL + 2} y={row * CELL + 9}>{number}</text>)}
  </svg>;
}

function Page({ title, crossword, s, filled = false }: { title: string; crossword: Crossword; s: Dictionary; filled?: boolean }) {
  const c = s.crossword;
  const { rows, cols, placed } = crossword;
  return <section className="print-sheet">
    <header className="print-head"><div><div className="eyebrow">{filled ? `${c.title}: ${s.print.keyTitle}` : c.title}</div><h1>{title}</h1></div>{!filled && <Fields pr={s.print} />}</header>
    <Grid crossword={crossword} filled={filled} label={c.gridLabel(cols, rows, placed.length)} />
    <div className="crossword-clues">{[false, true].map(down => <div key={String(down)}><h2>{down ? c.down : c.across}</h2>
      <ol>{placed.filter(item => item.down === down).map(({ word, clue, number }) => <li key={word} value={number}>{filled ? word : `${clue} (${c.letters(word.length).replace(" ", "\u00a0")})`}</li>)}</ol>
    </div>)}</div>
  </section>;
}

export default function CrosswordPage() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const c = t.crossword;
  const [test, setTest] = useState<TestRow | null>(null);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState<string[]>([]);
  const [withKey, setWithKey] = useState(true);

  useEffect(() => {
    api<{ test: TestRow }>(`/api/tests/${id}`)
      .then(result => setTest(result.test))
      .catch(cause => setError(serverMessage(t, cause instanceof Error ? cause.message : "", t.testPage.loadFailed)));
  }, [id]);

  const words = useMemo(() => test ? crosswordWords(test.variants) : [], [test]);
  // Unsure words start without a tick; `changed` holds the words the teacher has switched.
  const ticked = useMemo(() => words.filter(({ word, unsure }) => Boolean(unsure) === changed.includes(word)), [words, changed]);
  const crossword = useMemo(() => buildCrossword(ticked), [ticked]);
  const sheet = test ? dictionaries[testLocale(test.language)] : t;
  const enough = words.length >= MIN_WORDS;
  const ready = crossword.placed.length >= MIN_WORDS;
  return <div className="wrap print-page">
    <div className="no-print"><TeacherHeader current="tests" />
      <section className="page-head"><div className="eyebrow">{c.title}</div><h1>{test?.title || c.title}</h1><p className="muted">{c.lead}</p></section>
      {!test ? <div className="panel">{error || t.testPage.loading}</div> : <div className="panel stack" style={{ marginBottom: 24 }}>
        {!enough ? <p className="notice" role="status">{c.need(words.length, MIN_WORDS)}</p> : <>
          <div className="eyebrow" id="crossword-words">{c.words}</div>
          <p className="muted small">{c.wordsHint}</p>
          <div className="crossword-words" role="group" aria-labelledby="crossword-words">{words.map(item => { const { word, clue } = item; return <label className="option" key={word}><input type="checkbox" checked={ticked.includes(item)} onChange={() => setChanged(current => current.includes(word) ? current.filter(other => other !== word) : [...current, word])} /><span><b>{word}</b><span className="small">{clue}</span></span></label>; })}</div>
          <div role="status">{!ready && <p className="notice small">{c.tooFew(crossword.placed.length, MIN_WORDS)}</p>}{ready && crossword.left.length > 0 && <p className="notice small">{c.left(crossword.left.join(", "))}</p>}</div>
          <label className="option"><input type="checkbox" checked={withKey} onChange={e => setWithKey(e.target.checked)} />{t.print.answerKey}</label>
        </>}
        <div className="row" style={{ flexWrap: "wrap" }}><Link className="btn ghost" href={`/tests/${id}/print`}>{c.back}</Link>{enough && <button className="btn primary" disabled={!ready} onClick={() => window.print()}>{t.print.print}</button>}</div>
      </div>}
    </div>
    {test && ready && <><Page title={test.title} crossword={crossword} s={sheet} />{withKey && <Page title={test.title} crossword={crossword} s={sheet} filled />}</>}
  </div>;
}
