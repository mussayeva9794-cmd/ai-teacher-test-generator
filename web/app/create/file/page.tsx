"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { serverMessage } from "@/lib/i18n/server-message";
import { testMeta } from "@/lib/labels";
import { MAX_TEST_FILE_BYTES, readTestFile, TEST_FILE_ERRORS, type FileTest } from "@/lib/test-file";
import { TeacherHeader } from "../../teacher-nav";
import { useT } from "../../i18n-provider";

export default function OpenTestFilePage() {
  const router = useRouter();
  const t = useT();
  const f = t.testFile;
  const input = useRef<HTMLInputElement>(null);
  const creating = useRef(false); // set at once: a double click must not create two tests
  const [chosen, setChosen] = useState<{ source: string; test: FileTest } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function open(file: File) {
    setChosen(null); setError("");
    const source = file.size > MAX_TEST_FILE_BYTES ? null : await file.text().catch(() => "");
    const read = source === null ? { problem: "size" as const } : readTestFile(source);
    if ("problem" in read) setError(serverMessage(t, TEST_FILE_ERRORS[read.problem]));
    else setChosen({ source: source!, test: read.test });
  }
  async function create() {
    if (!chosen || creating.current) return;
    creating.current = true; setBusy(true); setError("");
    try { const { id } = await api<{ id: string }>("/api/tests/import", { method: "POST", body: chosen.source }); router.push(`/tests/${id}`); }
    catch (cause) { setError(serverMessage(t, cause instanceof Error ? cause.message : "")); setBusy(false); creating.current = false; }
  }
  const sizes = chosen ? Object.values(chosen.test.variants).map(variant => variant.questions.length) : [];
  return <div className="wrap"><TeacherHeader current="create" />
    <section className="page-head"><div className="eyebrow">{f.eyebrow}</div><h1>{f.title}</h1><p className="muted">{f.lead}</p><p className="small"><Link href="/create">{t.written.backToAi}</Link></p></section>
    <div className="panel stack page-enter" style={{ maxWidth: 720 }}>
      <div role="status" style={chosen ? undefined : { position: "absolute" }}>{chosen && <div className="stack" style={{ overflowWrap: "anywhere" }}><h2 style={{ margin: 0 }}>{chosen.test.title}</h2><p className="muted" style={{ margin: 0 }}>{testMeta(chosen.test)}</p>
        <p style={{ margin: 0 }}>{f.variants(sizes.length)}<br />{f.questions([...new Set([Math.min(...sizes), Math.max(...sizes)])].join("–"))}</p><p className="muted small" style={{ margin: 0 }}>{f.note}</p></div>}</div>
      {error && <div className="error" role="alert">{error}</div>}
      {/* No "accept": phones may not know the type of a file saved from a messenger and would not let it be chosen. */}
      <input ref={input} type="file" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void open(file); }} />
      <div className="without-ai">{chosen && <button type="button" className="btn primary" disabled={busy} onClick={() => void create()}>{busy ? t.written.creating : t.own.create}</button>}
        <button type="button" className={chosen ? "btn" : "btn primary"} disabled={busy} onClick={() => input.current?.click()}>{chosen || error ? f.chooseOther : f.choose}</button></div>
    </div>
  </div>;
}
