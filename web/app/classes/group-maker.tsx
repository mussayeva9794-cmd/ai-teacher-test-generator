"use client";

import { useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { groupsText, reshuffled, shownValue, splitIntoGroups, splitOptions, syncOrder, type SplitBy } from "@/lib/groups";
import { shuffled } from "@/lib/student-picker";
import { useT } from "../i18n-provider";
import { ScreenButtons, useModal, type Student } from "./student-picker";

// Like a picker round, the absences are about one day.
type Split = { day: string; order: string[]; absent: string[]; by: SplitBy; values: Record<SplitBy, number> };

const startSplit = (ids: string[]): Split =>
  ({ day: new Date().toDateString(), order: shuffled(ids), absent: [], by: "count", values: { count: 4, size: 2 } });

/** Splits the class for pair or group work. The groups stay here, so closing the screen does not lose them. */
export function GroupMaker({ className, students }: { className: string; students: Student[] }) {
  const g = useT().classes.groups;
  const [split, setSplit] = useState<Split | null>(null);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  function show() {
    const today = new Date().toDateString();
    setSplit(current => current?.day === today ? current : startSplit(students.map(student => student.id)));
    setOpen(true);
  }

  return <div>
    <button ref={opener} type="button" className="btn" onClick={show}>{g.open}</button>
    {open && split && <GroupScreen className={className} students={students} split={split} onChange={setSplit} opener={opener} onClose={() => setOpen(false)} />}
  </div>;
}

type ScreenProps = {
  className: string;
  students: Student[];
  split: Split;
  onChange: (split: Split) => void;
  opener: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/** The whole class sees this screen: names only. */
function GroupScreen({ className, students, split, onChange, opener, onClose }: ScreenProps) {
  const t = useT();
  const g = t.classes.groups;
  const dialog = useRef<HTMLDivElement>(null);
  // Tied to the split it was about: any change makes a new one, and the message goes for good.
  const [copied, setCopied] = useState<{ split: Split | null; ok: boolean }>({ split: null, ok: true });
  const { absent, by, values } = split;
  const order = syncOrder(split.order, students.map(student => student.id));
  const present = order.filter(id => !absent.includes(id)).length;
  const away = order.length - present;
  const label = (id: string) => students.find(student => student.id === id)?.label ?? "";
  const grouped = (ids: string[]) => splitIntoGroups(ids, absent, by, values[by]);
  const groups = grouped(order).map(ids => ids.map(label));
  const text = groupsText(className, groups, g.group);
  useModal(dialog, opener);

  async function copy() {
    setCopied({ split: null, ok: true });
    try { await navigator.clipboard.writeText(text); setCopied({ split, ok: true }); }
    catch { setCopied({ split, ok: false }); }
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.altKey && !event.ctrlKey && !event.metaKey) onClose();
  }
  const toggle = (id: string) => onChange({ ...split, absent: absent.includes(id) ? absent.filter(other => other !== id) : [...absent, id] });

  return createPortal(<div className="qr-overlay board groups" role="dialog" aria-modal="true" aria-label={g.open} tabIndex={-1} ref={dialog} onKeyDown={onKeyDown}>
    <div className="board-bar">
      <b>{className}</b>
      <ScreenButtons dialog={dialog} onClose={onClose} />
    </div>
    <div className="board-body">
      <div className="groups-setup">
        <div className="tabs" role="group" aria-label={g.by}>
          {(["count", "size"] as const).map(way => <button type="button" key={way} className={by === way ? "active" : ""} aria-pressed={by === way} onClick={() => onChange({ ...split, by: way })}>{g[way]}</button>)}
        </div>
        {groups.length > 0 && <div className="field"><select aria-label={g[by]} value={shownValue(present, by, values[by])} onChange={event => onChange({ ...split, values: { ...values, [by]: Number(event.target.value) } })}>
          {splitOptions(present, by).map(value => <option key={value} value={value}>{value}</option>)}
        </select></div>}
      </div>
      <details>
        <summary>{g.markAbsent}{away > 0 && ` (${away})`}</summary>
        <div className="groups-absent">{students.map(({ id, label }) => <label className="option" key={id}><input type="checkbox" checked={absent.includes(id)} onChange={() => toggle(id)} />{label}</label>)}</div>
      </details>
      <div className="groups-list" aria-live="polite">
        {groups.length ? groups.map((names, i) => <section key={i}>
          <h2>{g.group(i + 1)}</h2>
          <ul>{names.map((name, at) => <li key={at}>{name}</li>)}</ul>
        </section>) : <p>{g.tooFew}</p>}
      </div>
      {copied.split === split && !copied.ok && <><div className="error small" role="alert">{t.shareMessage.copyFailed}</div><label className="field">{g.list}<textarea autoFocus onFocus={event => event.target.select()} readOnly rows={8} value={text} /></label></>}
      {groups.length > 0 && <p className="muted groups-note">{g.note}</p>}
    </div>
    {groups.length > 0 && <div className="board-bar board-nav">
      <button type="button" className="btn primary" onClick={() => onChange({ ...split, order: reshuffled(order, grouped) })}>{g.again}</button>
      <button type="button" className="btn" onClick={() => void copy()}>{t.testPage.topicsCopy}</button>
      {copied.split === split && copied.ok && <span role="status">{t.testPage.missingCopied}</span>}
    </div>}
  </div>, document.body);
}
