"use client";

import { linksForMessage, type splitClasses } from "@/lib/class-links";
import type { ClassRow, ShareSettings, TestRow } from "@/lib/types";
import { useT } from "../../i18n-provider";
import { ShareMessage } from "./share-message";

/** More classes for the link in the form; nothing is ticked at first. */
export function MoreClasses({ classes, ids, onChange }: { classes: ClassRow[]; ids: string[]; onChange: (ids: string[]) => void }) {
  const m = useT().classLinks;
  return <fieldset className="written-fieldset more-classes"><legend className="small">{m.alsoFor}</legend><div className="row">{classes.map(({ id, name, web_class_members: { length } }) =>
    <label className="option" key={id}><input type="checkbox" disabled={!length} checked={length > 0 && ids.includes(id)} onChange={event => onChange(event.target.checked ? [...ids, id] : ids.filter(other => other !== id))} />{name} ({length || m.noStudents})</label>)}</div></fieldset>;
}

/** Which classes have a link and which do not, with one message for all the links. */
export function ClassLinks({ test, settings, ready, missing }: { test: TestRow; settings: ShareSettings } & Pick<ReturnType<typeof splitClasses>, "ready" | "missing">) {
  const m = useT().classLinks;
  const link = linksForMessage(ready, settings);
  return <div>
    {missing.length > 0 && <p className="error small"><b>{m.missing(missing.join(", "))}</b> {m.retry}</p>}
    {ready.length > 0 && <><p className="small"><b>{m.ready(ready.map(row => row.name).join(", "))}</b></p><ShareMessage key={link.url} test={test} link={link} startOpen /></>}
  </div>;
}
