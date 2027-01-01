"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/client";
import { breakable, cardPages, fitCards, questionCards, type Card, type CardFit } from "@/lib/cards";
import type { TestRow } from "@/lib/types";
import { dictionaries, type Dictionary } from "@/lib/i18n/dictionaries";
import { testLocale } from "@/lib/i18n/config";
import { serverMessage } from "@/lib/i18n/server-message";
import { variantLabel } from "@/lib/labels";
import { TeacherHeader } from "../../../../teacher-nav";
import { useT } from "../../../../i18n-provider";
import { MathText } from "../../../../math-text";

const Text = ({ text }: { text: string }) => <MathText text={breakable(text)} />;

function Face({ card, back, s, size }: { card: Card; back: boolean; s: Dictionary; size?: number }) {
  return <article className={back ? "card-face card-back" : "card-face"} style={size ? { "--size": size } as CSSProperties : undefined}>
    <small>{(back ? s.cards.answer : s.cards.question)(card.number)}</small>
    <div>{back ? card.answer.map((line, i) => <p key={i}><Text text={line} /></p>) : <>
      {card.note && <p className="card-note"><Text text={card.note} /></p>}
      <p><b><Text text={card.question} /></b></p>
      {card.lines.length > 0 && <ul>{card.lines.map((line, i) => <li key={i}><Text text={line} /></li>)}</ul>}
    </>}</div>
  </article>;
}

export default function CardsPage() {
  const { id } = useParams<{ id: string }>();
  const t = useT();
  const c = t.cards;
  const [test, setTest] = useState<TestRow | null>(null);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState("Variant A");
  const [fold, setFold] = useState(false);
  const [measured, setMeasured] = useState<{ cards: Card[]; fits: (CardFit | null)[] }>();
  const probe = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ test: TestRow }>(`/api/tests/${id}`)
      .then(result => setTest(result.test))
      .catch(cause => setError(serverMessage(t, cause instanceof Error ? cause.message : "", t.testPage.loadFailed)));
  }, [id]);

  const sheet = test ? dictionaries[testLocale(test.language)] : t;
  const names = Object.keys(test?.variants ?? {});
  const name = names.includes(chosen) ? chosen : names[0];
  const { cards, written, unfinished } = useMemo(() => questionCards(test?.variants[name]?.questions ?? [], name, sheet), [test, name, sheet]);
  // The browser itself tells whether a text fits, so formulas and any font are measured exactly; again once the fonts of formulas have loaded.
  useLayoutEffect(() => {
    const measure = () => {
      const box = probe.current;
      if (!box?.offsetWidth) return; // hidden while printing
      setMeasured({ cards, fits: fitCards(cards.length, (rows, size) => {
        box.style.setProperty("--rows", String(rows));
        box.style.setProperty("--size", String(size));
        return Array.from(box.children, face => face.scrollHeight <= face.clientHeight && face.lastElementChild!.scrollWidth <= face.lastElementChild!.clientWidth);
      }) });
    };
    measure();
    document.fonts.addEventListener("loadingdone", measure);
    return () => document.fonts.removeEventListener("loadingdone", measure);
  }, [cards]);
  const fits = measured?.cards === cards ? measured.fits : [];
  const pages = cardPages(fits, fold);
  const numbers = (keep: (fit: CardFit | null) => boolean) => cards.filter((_, i) => i in fits && keep(fits[i])).map(card => card.number);
  const larger = numbers(fit => Boolean(fit && fit.rows < 4));
  const tooLong = numbers(fit => !fit);

  return <div className="wrap print-page">
    <div className="no-print"><TeacherHeader current="tests" />
      <section className="page-head"><div className="eyebrow">{c.open}</div><h1>{test?.title || c.open}</h1><p className="muted">{c.lead}</p></section>
      {!test ? <div className="panel">{error || t.testPage.loading}</div> : <div className="panel stack" style={{ marginBottom: 24 }}>
        {names.length > 1 && <div className="row print-choices" role="radiogroup" aria-label={t.print.variants}>{names.map(item => <label className="option" key={item}><input type="radio" name="variant" checked={item === name} onChange={() => setChosen(item)} />{variantLabel(item, t)}</label>)}</div>}
        {pages.length > 0 && <>
          <div className="eyebrow" id="cards-way">{t.print.title}</div>
          <div className="row print-choices" role="radiogroup" aria-labelledby="cards-way">{[false, true].map(way => <label className="option" key={String(way)}><input type="radio" name="way" checked={fold === way} onChange={() => setFold(way)} />{way ? c.fold : c.twoSided}</label>)}</div>
          <p className="muted small">{fold ? c.foldHint : c.twoSidedHint}</p>
        </>}
        <div className="stack" role="status">
          {pages.length > 0 ? <b>{c.total(cards.length - tooLong.length, fold ? pages.length : pages.length / 2)}</b> : <p className="notice">{c.empty}</p>}
          {larger.length > 0 && <p className="muted small">{c.larger(larger.join(", "))}</p>}
          {written.length > 0 && <p className="notice small">{c.written(written.length, written.join(", "))}</p>}
          {unfinished.length > 0 && <p className="notice small">{c.unfinished(unfinished.length, unfinished.join(", "))}</p>}
          {tooLong.length > 0 && <p className="notice small">{c.tooLong(tooLong.length, tooLong.join(", "))}</p>}
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}><Link className="btn ghost" href={`/tests/${id}/print`}>{t.crossword.back}</Link>{pages.length > 0 && <button className="btn primary" onClick={() => window.print()}>{t.print.print}</button>}</div>
      </div>}
      <div className="card-probe" ref={probe} aria-hidden="true">{cards.flatMap((card, i) => [false, true].map(back => <Face key={`${i}-${back}`} card={card} back={back} s={sheet} />))}</div>
    </div>
    {pages.map(({ rows, backs, faces }, i) => <section className={`card-sheet${fold ? " card-fold" : backs ? " card-backs" : ""}`} key={i} style={{ "--rows": rows } as CSSProperties}>
      {faces.map((face, at) => face ? <Face key={at} card={cards[face.card]} back={face.back} s={sheet} size={fits[face.card]!.sizes[Number(face.back)]} /> : <span key={at} />)}
    </section>)}
  </div>;
}
