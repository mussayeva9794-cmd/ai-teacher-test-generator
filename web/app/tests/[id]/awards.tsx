"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { deserves, fitted, PLACES, ranking, type Ranked } from "@/lib/awards";
import { BANDS } from "@/lib/class-report";
import { api } from "@/lib/client";
import { testLocale } from "@/lib/i18n/config";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { formatDate } from "@/lib/i18n/format";
import { markGroups, type MarkLink, type MarkWork } from "@/lib/mark-list";
import { shorten } from "@/lib/result-slips";
import type { ClassRow, TestRow } from "@/lib/types";
import { useI18n } from "../../i18n-provider";
import { markGroupName } from "./mark-list";
import { PrintDialog } from "./result-slips";

type Props = { test: Pick<TestRow, "title" | "language" | "owner_id">; links: MarkLink[]; load: () => Promise<MarkWork[]> };

const savedSigner = (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } };

/** Opens the certificates for the best results, one A4 page for each student. */
export function Awards(props: Props) {
  const a = useI18n().t.awards;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return <section className="panel stack">
    <div><button ref={opener} type="button" className="btn" onClick={() => setOpen(true)}>{a.title}</button></div>
    <p className="muted small" style={{ margin: 0 }}>{a.lead}</p>
    {open && <AwardsView {...props} opener={opener} onClose={() => setOpen(false)} />}
  </section>;
}

function AwardsView({ test, links, load, opener, onClose }: Props & { opener: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const { t, date } = useI18n();
  const a = t.awards, p = t.testPage;
  // Read by students and parents, so it is in the language of the test, like the result slips.
  const locale = testLocale(test.language), paper = dictionaries[locale].awards;
  const signer = `mugalim_award_signer:${test.owner_id}:${locale}`; // The signed-in teacher: only its owner can open a test.
  const dialog = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<{ works: MarkWork[]; classes: ClassRow[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retries, setRetries] = useState(0);
  const [rule, setRule] = useState({ groupId: "", places: true, least: String(BANDS[0].from) });
  // Only what the teacher changed by hand; another rule starts anew.
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [words, setWords] = useState(() => ({ heading: paper.heading, text: paper.text(shorten(test.title.trim(), 160)), signer: savedSigner(signer) ?? paper.signerDefault, date: formatDate(locale, new Date()) }));
  const [withResult, setWithResult] = useState(false);

  useEffect(() => { try { window.localStorage.setItem(signer, words.signer); } catch { /* private mode */ } }, [signer, words.signer]);
  useEffect(() => {
    let current = true;
    setFailed(false);
    // As in the marks for the journal: a test given to no class does not need the class lists.
    const classes = api<{ classes: ClassRow[] }>("/api/classes").then(result => result.classes)
      .catch(cause => { if (links.some(link => link.class_id)) throw cause; return []; });
    Promise.all([load(), classes]).then(([works, rows]) => { if (current) setData({ works, classes: rows }); }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [retries]);

  const groups = useMemo(() => data ? markGroups(links, data.classes, data.works) : [], [data, links]);
  const { ranked, waiting } = useMemo(() => ranking(data?.works ?? [], groups, groups.find(group => group.id === rule.groupId), p.topicsNoName), [data, groups, rule.groupId, p]);
  const meets = (row: Ranked) => deserves(row, rule.places ? null : Number(rule.least));
  const chosen = ranked.filter(row => picked[row.key] ?? meets(row));
  const winners = ranked.filter(meets), others = ranked.filter(row => !meets(row));
  const change = (next: Partial<typeof rule>) => { setRule({ ...rule, ...next }); setPicked({}); };
  const input = (key: keyof typeof words, label: string, maxLength: number) => <label className="field">{label}<input value={words[key]} maxLength={maxLength} onChange={event => setWords({ ...words, [key]: event.target.value })} /></label>;
  const list = (rows: Ranked[]) => <div className="award-list">{rows.map(row => <label className="option" key={row.key}>
    <input type="checkbox" checked={picked[row.key] ?? meets(row)} onChange={event => setPicked({ ...picked, [row.key]: event.target.checked })} />
    <span>{row.label}</span><b className="small">{rule.places && meets(row) && `${a.place(row.place)} · `}{row.percentage}%</b>
  </label>)}</div>;

  return <PrintDialog title={a.title} ready={chosen.length > 0} dialog={dialog} opener={opener} onClose={onClose}>
    {failed ? <div className="error row" role="alert"><span>{p.resultsFailed}</span><button type="button" className="btn" onClick={() => { dialog.current?.focus(); setRetries(retries + 1); }}>{p.refresh}</button></div>
      : !data ? <p role="status">{t.common.loading}</p>
      : <div className="stack no-print">
        {groups.length > 1 && <label className="field">{t.markList.group}<select value={rule.groupId} onChange={event => change({ groupId: event.target.value })}><option value="">{t.markList.all}</option>{groups.map(group => <option key={group.id} value={group.id}>{markGroupName(group, t, date)}</option>)}</select></label>}
        <div className="grid cols-2" role="radiogroup" aria-label={a.who}>
          {[true, false].map(places => <label className="option" key={String(places)}><input type="radio" name="award-rule" checked={rule.places === places} onChange={() => change({ places })} />{places ? a.topThree : a.fromPercent}</label>)}
        </div>
        {rule.places ? <p className="muted small">{a.ties}</p> : <label className="field">{a.least}<input type="number" min={1} max={100} value={rule.least} onChange={event => change({ least: event.target.value })} /></label>}
        {waiting > 0 && <p className="notice small">{a.waiting(waiting)}</p>}
        {winners.length ? list(winners) : <p className="notice">{ranked.length ? a.nobody : a.noneChecked}</p>}
        {others.length > 0 && <details><summary>{a.others(others.length)}</summary>{list(others)}</details>}
        {chosen.some(row => !row.name) && <p className="notice small">{a.noName}</p>}
        <div className="grid cols-2">{input("heading", a.headingField, 50)}{input("date", a.dateField, 40)}</div>
        <label className="field">{a.textField}<textarea value={words.text} maxLength={300} onChange={event => setWords({ ...words, text: event.target.value })} /></label>
        {input("signer", a.signerField, 120)}
        <label className="option"><input type="checkbox" checked={withResult} onChange={event => setWithResult(event.target.checked)} />{a.withResult}</label>
        <b role="status">{a.count(chosen.length)}</b>
      </div>}
    {chosen.map(row => <article className="award" lang={locale} key={row.key}><div>
      <p className="award-heading" style={size(words.heading, 15, 24, 11)}>{words.heading}</p>
      <div>
        <h2 style={size(row.name, 13, 40, 18)}>{row.name}</h2>
        <p className="award-text" style={size(words.text, 7, 170, 36)}>{words.text}</p>
        {rule.places && row.place <= PLACES && row.percentage > 0 && <p className="award-place">{paper.place(row.place)}</p>}
        {withResult && <p>{paper.result(row.percentage)}</p>}
      </div>
      <footer><span>{words.date}</span><span>{words.signer}</span></footer>
    </div></article>)}
  </PrintDialog>;
}

const size = (...given: Parameters<typeof fitted>) => ({ fontSize: `calc(${fitted(...given)} * var(--mm))` });
