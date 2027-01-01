"use client";

import { leftToCheck, type MapItem } from "@/lib/question-map";
import { useT } from "../../i18n-provider";

type Props = { items: MapItem[]; onGo: (number: number) => void };

const chipClass = ({ answered, marked }: Pick<MapItem, "answered" | "marked">) => `question-chip${answered ? " answered" : ""}${marked ? " marked" : ""}`;

function Chips({ items, current, onGo }: Props & { current?: number }) {
  const st = useT().student;
  return <div className="question-chips">{items.map(item => <button type="button" key={item.id} className={chipClass(item)}
    aria-label={st.questionState(item.number, item.answered, item.marked)} aria-current={item.number === current || undefined} onClick={() => onGo(item.number)}>{item.number}</button>)}</div>;
}

/** One chip for each question; the page decides how to get to it. `current` is the open question when they are shown one at a time. */
export function QuestionNav({ items, current, onGo }: Props & { current?: number }) {
  const st = useT().student;
  if (!items.length) return null;
  const legend = [[st.hasAnswer, true, false], [st.noAnswer, false, false], [st.marked, false, true]] as const;
  return <nav className="question-map" aria-label={st.questionMap}>
    <Chips items={items} current={current} onGo={onGo} />
    <div className="question-legend small muted" aria-hidden="true">{legend.map(([label, answered, marked]) => <span key={label}><i className={chipClass({ answered, marked })} />{label}</span>)}</div>
  </nav>;
}

/** The name stays the same; aria-pressed and the dashed border, as on the chip, tell that it is on. */
export function MarkToggle({ item, total, onToggle }: { item: MapItem; total: number; onToggle: () => void }) {
  const st = useT().student;
  return <button type="button" className="mark-toggle" aria-pressed={item.marked} aria-label={`${st.returnLater}. ${st.questionOf(item.number, total)}`} onClick={onToggle}>{st.returnLater}</button>;
}

/** In the dialog before sending: the questions without an answer and the marked ones. */
export function LeftToCheck({ items, onGo }: Props) {
  const st = useT().student;
  const { empty, marked } = leftToCheck(items);
  return <>{([[st.noAnswer, empty], [st.marked, marked]] as const).map(([label, list]) => list.length > 0 &&
    <div className="question-left" role="group" aria-label={label} key={label}><b className="small">{label}</b><Chips items={list} onGo={onGo} /></div>)}</>;
}
