"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/client";
import type { ClassRow, QuestionType, TestRow, TestVariant, ShareSettings } from "@/lib/types";
import { isValidVariant, isWrittenType } from "@/lib/question-validation";
import { boardQuestions } from "@/lib/board-review";
import { fixLetters } from "@/lib/lookalike-letters";
import type { QuestionRef } from "@/lib/mistakes-test";
import { makeVariants } from "@/lib/make-variants";
import { copyPrefix } from "@/lib/question-difficulty";
import { editorQuestion, type PasteResult } from "@/lib/paste-questions";
import { duplicateQuestion, MAX_QUESTIONS, moveQuestion } from "@/lib/question-order";
import { copyTaken, type TakenQuestion } from "@/lib/take-questions";
import { hasPrivateMaterial, testFileName, writeTestFile } from "@/lib/test-file";
import { blankQuestion, QuestionEditor } from "./question-editor";
import { PasteQuestions } from "./paste-questions";
import { TakeQuestions } from "./take-questions";
import { BoardQr } from "./board-qr";
import { BoardReview } from "./board-review";
import { StudentPreview } from "./student-preview";
import { TestCheck } from "./test-check";
import { ClassAnalytics } from "./class-analytics";
import { ClassCompare } from "./class-compare";
import { ClassReport } from "./class-report";
import { Awards } from "./awards";
import { MarkList } from "./mark-list";
import { MistakeSheets } from "./mistake-sheets";
import { ResultSlips } from "./result-slips";
import { NotSubmitted } from "./not-submitted";
import { PaperReview } from "./paper-review";
import { RubricEditor } from "./rubric-editor";
import { DraftOffer, useEditDraft } from "./edit-draft";
import { AttemptQuestion } from "./attempt-question";
import { DictationCheck, EssayScorer } from "./written-review";
import { SorAnalysis } from "./sor-analysis";
import { ShareMessage } from "./share-message";
import { ClassLinks, MoreClasses } from "./class-links";
import { chosenClasses, linkClasses, linksForMessage, otherClasses, splitClasses } from "@/lib/class-links";
import { shareMessage } from "@/lib/share-message";
import { schoolGrade } from "@/lib/dictation";
import { journalRows, type JournalRow } from "@/lib/journal";
import { contentMark } from "@/lib/edit-draft";
import { linkState, localInputValue } from "@/lib/link-state";
import { csvCell } from "@/lib/csv-export";
import { formatDate } from "@/lib/i18n/format";
import { progressFileName } from "@/lib/progress-export";
import { hasExplicitShareScope, normalizeEmailAllowlist } from "@/lib/share-access";
import { testMeta, variantLabel } from "@/lib/labels";
import { canStartAttempt } from "@/lib/attempt-window";
import { TeacherHeader } from "../../teacher-nav";
import { useI18n } from "../../i18n-provider";
import { serverMessage } from "@/lib/i18n/server-message";
import type { Dictionary } from "@/lib/i18n/dictionaries";

type LinkRow = { id: string; token: string; url: string; variant_name: string; class_id: string | null; is_active: boolean; settings: ShareSettings; created_at: string; outdated?: number | null };
type Attempt = { id: string; link_id: string; student_id: string; student_name: string; student_email?: string | null; problems?: Record<string, { question: string; answer: string }>; csv_student_name?: string; csv_student_email?: string; variant_name: string; percentage: number | null; answers: Record<string, unknown>; result: { requires_manual_review?: boolean; manually_reviewed_by?: string; per_question_scoring?: string; per_question: { id: string; skill_tag: string; score: number | null; auto_score?: number; requires_manual_review?: boolean; dictation?: unknown }[] }; submitted_at: string; integrity?: Integrity | null; versions?: Record<string, string> };
type Integrity = { leaves: number; pastes: number; copies: number; auto_submitted: boolean; away_seconds: number; question_seconds: Record<string, number> };
type AttemptSummary = { count: number; graded_count: number; pending_review: number; average: number };
type Suggestion = { attempt_id: string; percentage: number; questions: { id: string; score: number; comment: string }[] };
type AttemptsResponse = { attempts: Attempt[]; summary: AttemptSummary; page: number; page_size: number; total_pages: number; has_more: boolean };

function questionScoreLabel(t: Dictionary, attempt: Attempt, { stored, score }: JournalRow<Attempt["result"]["per_question"][number]>) {
  const unscored = attempt.result?.per_question_scoring === "unscored" || attempt.result?.manually_reviewed_by;
  if (stored.requires_manual_review && !unscored) return t.testPage.scoreNeedsReview;
  if (score === null || (unscored && stored.dictation)) return t.testPage.scoreNotPerQuestion;
  const percent = `${Math.round(score * 100)}%`;
  if (stored.dictation) return percent;
  if (score > 0 && score < 1) return unscored ? t.student.reviewPartly : `${t.student.reviewPartly} · ${percent}`;
  return score > 0 ? t.student.reviewRight : t.student.reviewWrong;
}

function integrityLabel(t: Dictionary, integrity: Integrity | null | undefined) {
  if (!integrity) return "—";
  const p = t.testPage;
  const parts = [
    integrity.auto_submitted ? p.integrityAuto : "",
    integrity.leaves ? p.integrityLeaves(integrity.leaves, integrity.away_seconds) : "",
    integrity.pastes ? p.integrityPastes(integrity.pastes) : "",
    integrity.copies ? p.integrityCopies(integrity.copies) : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : p.integrityNone;
}

function SourcesPanel({ variant, t }: { variant: TestVariant; t: Dictionary }) {
  if (!variant.sources?.length) return null;
  return <section className="panel stack"><div><div className="eyebrow">{t.testPage.sourcesEyebrow}</div><h3 style={{ margin: "6px 0" }}>{t.testPage.sourcesTitle}</h3></div>{variant.sources.map((source, index) => <div className="list-item" key={`${source.label}-${index}`}><b>{source.label}</b>{source.pages && <div className="muted small">{source.pages}</div>}{source.url && <a className="small" href={source.url} target="_blank" rel="noreferrer">{t.testPage.sourcesOpen}</a>}</div>)}<p className="small muted">{t.testPage.sourcesNote}</p></section>;
}

/** What tells two links of one variant apart. */
function LinkLimits({ settings }: { settings: ShareSettings | null }) {
  const { t, date } = useI18n();
  const limits = [
    settings?.deadline_at && t.shareMessage.deadline(date(settings.deadline_at, "dateTime")),
    settings && settings.timer_minutes > 0 && t.shareMessage.timer(settings.timer_minutes),
  ].filter(Boolean);
  return limits.length ? <p className="small">{limits.join(" · ")}</p> : null;
}

const manualId = (prefix = "manual") => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export default function TestPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { t, intl, date } = useI18n();
  const p = t.testPage;
  const err = (cause: unknown, fallback: string) => serverMessage(t, cause instanceof Error ? cause.message : "", fallback);
  const [test, setTest] = useState<TestRow | null>(null);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [summary, setSummary] = useState<AttemptSummary>({ count: 0, graded_count: 0, pending_review: 0, average: 0 });
  const [fresh, setFresh] = useState(false); // `attempts` was asked for after the results tab, or its page, was opened
  const journal = useRef({ open: false, page: 0, sent: 0, answered: 0 }); // one per opening of the results tab or of its page
  const [resultsPage, setResultsPage] = useState(0);
  const [totalPages, setTotalPages] = useState(-1); // below zero until the first results arrive
  const [sorTyped, setSorTyped] = useState<Record<string, string>>({}); // what the teacher typed in the written analysis; here it survives another tab
  const [exporting, setExporting] = useState(false);
  const [reviewScores, setReviewScores] = useState<Record<string, string>>({});
  const search = useSearchParams();
  const [tab, setTab] = useState(search.get("tab") === "results" ? "results" : "review");
  const [variantName, setVariantName] = useState("Variant A");
  const [settings, setSettings] = useState<ShareSettings>({ allowed_students: [], deadline_at: null, timer_minutes: 0, one_question_at_a_time: true, randomize: true, reveal_score: false, reveal_answers: false, strict_mode: false, leave_limit: 2, question_seconds: 90, require_fullscreen: true });
  const [allowedText, setAllowedText] = useState("");
  const [selectedClassId, setSelectedClassId] = useState("");
  const [classLoadError, setClassLoadError] = useState("");
  const [moreClassIds, setMoreClassIds] = useState<string[]>([]);
  const [batch, setBatch] = useState<{ form: string; made: Record<string, string> } | null>(null); // the last press for several classes
  const [busy, setBusy] = useState(false);
  const [regenerating, setRegenerating] = useState("");
  const [qrLink, setQrLink] = useState<LinkRow | null>(null);
  const [previewing, setPreviewing] = useState(""); // what is open over the page: "student" or "board"
  const previewButton = useRef<HTMLButtonElement>(null);
  const boardButton = useRef<HTMLButtonElement>(null);
  const previewLeft = useRef(true);
  // The preview, or the board, is a history entry of its own, so Back closes it and the edits stay. The entry says which is open.
  function syncPreview() {
    // Only its button opens the board: after a reload or Forward another variant may be on the screen.
    if (window.history.state?.studentPreview === "board") window.history.replaceState({ ...window.history.state, studentPreview: undefined }, "");
    const open = Boolean(window.history.state?.studentPreview);
    previewLeft.current = !open;
    setPreviewing(open ? "student" : "");
  }
  useEffect(() => {
    syncPreview(); // a page reloaded with the preview open is still on its entry
    window.addEventListener("popstate", syncPreview);
    return () => window.removeEventListener("popstate", syncPreview);
  }, []);
  function openPreview(kind: "student" | "board") {
    // The rest of the state belongs to the Next router, which needs it on the way back.
    if (previewLeft.current) window.history.pushState({ ...window.history.state, studentPreview: kind }, "");
    previewLeft.current = false;
    setPreviewing(kind);
  }
  function closePreview() {
    // Going back takes a moment: a second Escape must not leave the test too.
    if (previewLeft.current) return;
    previewLeft.current = true;
    window.history.back();
  }
  // Every attempt, loaded on request for the class analytics.
  const [allAttempts, setAllAttempts] = useState<Attempt[] | null>(null);
  const [analyticsBusy, setAnalyticsBusy] = useState(false);
  // The questions as each link gave them, by link id; loaded when the first work of that link is opened.
  const [linkVersions, setLinkVersions] = useState<Record<string, Record<string, string> | null>>({});
  const versionsRequest = useRef<Promise<AttemptsResponse> | null>(null); // one for all works opened meanwhile
  const [versionsFailed, setVersionsFailed] = useState(false);
  const [suggestions, setSuggestions] = useState<Record<string, Suggestion>>({});
  const skippedForAi = useRef<string[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [newType, setNewType] = useState<QuestionType>("multiple_choice");
  const [pasted, setPasted] = useState("");
  const [taken, setTaken] = useState<TakenQuestion[]>([]); // ticked in other tests, not added yet
  const [error, setError] = useState("");
  const [resultsError, setResultsError] = useState("");
  const [message, setMessage] = useState("");
  // Read out to screen readers after a question is moved or copied; the count makes a repeated text news again.
  const [announcement, setAnnouncement] = useState({ text: "", count: 0 });
  const announce = (text: string) => setAnnouncement(current => ({ text, count: current.count + 1 }));
  // The card to bring back to where the teacher was looking once the list has changed.
  const follow = useRef<{ id: string; top: number; focus: string } | null>(null);
  // What the server last confirmed; edits that differ from it are unsaved.
  const savedSnapshot = useRef("");
  const dirtyRef = useRef(false);
  const snapshot = (row: TestRow) => JSON.stringify({ title: row.title, variants: row.variants });
  const dirty = Boolean(test) && snapshot(test!) !== savedSnapshot.current;
  dirtyRef.current = dirty;
  // Results speak of the test as it is stored, not of edits that are still open.
  const saved = useMemo<Pick<TestRow, "title" | "variants">>(() => JSON.parse(savedSnapshot.current || '{"title":"","variants":{}}'), [savedSnapshot.current]);
  // An unchanged title is not sent, so an old test without one can still be saved, archived or restored.
  const titleChanged = dirty && test!.title.trim() !== JSON.parse(savedSnapshot.current || "{}").title?.trim();
  const titleMissing = titleChanged && !test!.title.trim();
  const titleInput = useRef<HTMLInputElement>(null);
  const titleError = t.serverErrors["Test title is required."];
  const { offer, settle, sending } = useEditDraft(test, saved, dirty);
  const toolbar = useRef<HTMLDivElement>(null);
  function settleOffer(restore: boolean) {
    // A variant that only the saved test has stays.
    if (restore && offer) setTest(current => current && { ...current, title: offer.title, variants: { ...current.variants, ...offer.variants } });
    settle(restore);
    setError(""); setMessage(restore ? t.editDraft.restored : ""); announce("");
    toolbar.current?.querySelector<HTMLElement>(".active")?.focus(); // the pressed button is gone
  }
  const canLeave = () => !dirtyRef.current || window.confirm(p.confirmLeave);

  /** Call at the moment of asking for attempts: an answer older than one already shown, for another page, or asked for before the results were opened, is dropped. */
  function attemptsReceiver() {
    const opened = journal.current, request = ++opened.sent;
    return (result: AttemptsResponse) => {
      if (opened !== journal.current || opened.page !== resultsPage || request < opened.answered) return;
      opened.answered = request;
      setAttempts(result.attempts); setSummary(result.summary); setTotalPages(result.total_pages); setResultsError(""); setFresh(opened.open);
    };
  }
  async function refresh() {
    try {
      const [testResult, linkResult] = await Promise.all([
        api<{ test: TestRow }>(`/api/tests/${id}`),
        api<{ links: LinkRow[] }>(`/api/tests/${id}/share`),
      ]);
      if (!dirtyRef.current) { setTest(testResult.test); savedSnapshot.current = snapshot(testResult.test); }
      setLinks(linkResult.links);
      try {
        const showAttempts = attemptsReceiver();
        const attemptResult = await api<AttemptsResponse>(`/api/tests/${id}/attempts?page=${resultsPage}`);
        showAttempts(attemptResult);
      } catch (cause) {
        setResultsError(err(cause, p.resultsFailed));
      }
      try {
        const classResult = await api<{ classes: ClassRow[] }>("/api/classes");
        setClasses(classResult.classes);
        setClassLoadError("");
      } catch {
        setClasses([]);
        setClassLoadError(p.classesUnavailable);
      }
    } catch (cause) { setError(err(cause, p.loadFailed)); }
  }
  useEffect(() => { void refresh(); }, [id, resultsPage]);
  // A whole text cannot be written against a per-question clock: off by default for written works.
  const writtenTest = Boolean(test && Object.values(test.variants).some(variant => variant.questions.some(question => isWrittenType(question.type))));
  useEffect(() => { if (writtenTest) setSettings(current => ({ ...current, question_seconds: 0 })); }, [writtenTest]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    if (tab !== "results") return;
    journal.current = { open: true, page: resultsPage, sent: 0, answered: 0 };
    const poll = () => {
      api<AttemptsResponse>(`/api/tests/${id}/attempts?page=${resultsPage}`)
        .then(attemptsReceiver())
        .catch(cause => setResultsError(err(cause, p.resultsRefreshFailed)));
    };
    poll();
    const timer = setInterval(poll, 10000);
    return () => { clearInterval(timer); journal.current.open = false; setFresh(false); };
  }, [tab, id, resultsPage]);

  // Deadlines pass while the page is open: the form and the link cards are drawn again.
  const [, tick] = useState(0);
  useEffect(() => {
    if (tab !== "share") return;
    const timer = setInterval(() => tick(count => count + 1), 10000);
    return () => clearInterval(timer);
  }, [tab]);

  function editVariant(mutator: (variant: TestVariant) => void) {
    setMessage("");
    setTest(current => {
      if (!current) return current;
      const variants = structuredClone(current.variants);
      mutator(variants[variantName]);
      return { ...current, variants };
    });
  }
  /** An edit like any other: nothing is stored until the teacher saves. */
  function fixAllLetters() {
    const { variants, count } = fixLetters(test!.variants);
    setTest(current => current && { ...current, variants });
    setError(""); setMessage(t.check.lettersFixed(count));
  }
  const cardOf = (questionId: string) => document.getElementById(`question-${questionId}`);
  useLayoutEffect(() => {
    const next = follow.current;
    const card = next && cardOf(next.id);
    follow.current = null;
    if (!next || !card) return;
    window.scrollBy({ top: card.getBoundingClientRect().top - next.top, behavior: "instant" });
    // At the end of the list the pressed button is disabled; its neighbour takes the focus.
    (card.querySelector<HTMLElement>(next.focus) ?? card.querySelector<HTMLElement>("[data-move]:enabled"))?.focus();
  }, [test]);
  function shiftQuestion(questionId: string, index: number, step: -1 | 1) {
    follow.current = { id: questionId, top: cardOf(questionId)?.getBoundingClientRect().top ?? 0, focus: `[data-move="${step}"]:enabled` };
    editVariant(v => moveQuestion(v, index, step));
    announce(p.questionMoved(index + step + 1));
  }
  function copyQuestion(questionId: string, index: number) {
    const copyId = manualId(copyPrefix(test!.variants, questionId));
    follow.current = { id: copyId, top: cardOf(questionId)?.getBoundingClientRect().top ?? 0, focus: "textarea" };
    editVariant(v => duplicateQuestion(v, index, copyId));
    announce(p.questionCopied(index + 2));
  }
  function addPasted({ questions, skipped }: PasteResult) {
    const added = questions.map(question => editorQuestion(question, manualId()));
    if (!skipped.length) follow.current = { id: added[0].id, top: 280, focus: "textarea" };
    editVariant(v => { v.questions.push(...added); });
    setPasted(skipped.map(block => block.text).join("\n").trim());
    setMessage(t.paste.added(added.length, variantLabel(variantName, t), skipped.length));
  }
  function addTaken(chosen: TakenQuestion[]) {
    const added = copyTaken(chosen, test!.variants, manualId);
    editVariant(v => { v.questions.push(...added); });
    setTaken([]);
    setMessage(t.paste.added(added.length, variantLabel(variantName, t), 0));
  }
  function addVariants() {
    setMessage("");
    // A broken question is fixed once, before it is in four variants.
    if (!isValidVariant(currentVariant)) { setError(p.fixProblems(variantLabel(variantName, t))); return; }
    if (!fourVariants || !window.confirm(p.confirmFourVariants)) return;
    setError("");
    setTest(current => current && Object.keys(current.variants).length === 1 ? { ...current, variants: fourVariants } : current);
    setMessage(p.fourVariantsAdded);
    // The pressed button is gone: the first new variant takes the focus, in sight below the sticky bar.
    requestAnimationFrame(() => {
      const tabs = variantTabs.current;
      if (!tabs) return;
      tabs.querySelectorAll("button")[1]?.focus({ preventScroll: true });
      tabs.style.scrollMarginTop = `${(document.querySelector<HTMLElement>(".save-bar")?.offsetHeight ?? 0) + 24}px`;
      tabs.scrollIntoView({ block: "nearest" });
    });
  }
  async function regenerateQuestion({ id: questionId, question: wording, type, skill_tag }: TestVariant["questions"][number]) {
    if (!test) return;
    // The server knows only the stored variants.
    if (!saved.variants[variantName]) { setMessage(""); setError(p.variantNotSaved); return; }
    if (!window.confirm(p.confirmRegenerate)) return;
    const variant = variantName;
    setRegenerating(questionId); setError(""); setMessage("");
    try {
      const { question } = await api<{ question: TestVariant["questions"][number] }>(`/api/tests/${id}/regenerate`, {
        method: "POST", body: JSON.stringify({ variant_name: variant, question_id: questionId, question: wording, type, skill_tag }),
      });
      setTest(current => {
        if (!current) return current;
        const variants = structuredClone(current.variants);
        const at = variants[variant].questions.findIndex(item => item.id === questionId);
        if (at >= 0) {
          variants[variant].questions[at] = question;
          // The old criterion and descriptor described the old question.
          const assessment = variants[variant].assessment;
          if (assessment) assessment.rows = assessment.rows.filter(row => row.task !== at + 1);
        }
        return { ...current, variants };
      });
      setMessage(p.regenerated);
    } catch (cause) { setError(err(cause, p.regenerateFailed)); }
    finally { setRegenerating(""); }
  }
  /** The link gives an older version of the test to students who can still open it: the links of an archived class do not work. */
  const isOutdated = (link: LinkRow) => typeof link.outdated === "number" && linkState(link) === "open" && !classes.some(row => row.id === link.class_id && !row.is_active);
  /** Whether everything is stored now. What stops it is shown on the questions tab. */
  async function save(status?: TestRow["status"]): Promise<boolean> {
    if (!test) return false;
    setMessage("");
    if (titleMissing) {
      setError(titleError); setTab("review");
      titleInput.current?.focus({ preventScroll: true });
      // Once the message is drawn, put the field right below the sticky bar, whatever its height.
      requestAnimationFrame(() => {
        const input = titleInput.current;
        input?.focus({ preventScroll: true });
        if (input) input.style.scrollMarginTop = `${(document.querySelector<HTMLElement>(".save-bar")?.offsetHeight ?? 0) + 48}px`;
        input?.scrollIntoView({ block: "start" });
      });
      return false;
    }
    // Name the first broken variant instead of letting the server reject the whole save.
    const broken = Object.keys(test.variants).find(name => !isValidVariant(test.variants[name]));
    if (broken) { setVariantName(broken); setTab("review"); setError(p.fixProblems(variantLabel(broken, t))); return false; }
    setBusy(true); setError(""); setMessage("");
    sending.current = contentMark(test);
    try {
      await api(`/api/tests/${id}`, { method: "PATCH", body: JSON.stringify({ variants: test.variants, ...(titleChanged ? { title: test.title } : {}), ...(status ? { status } : {}) }) });
      // Mark only what was sent as saved; edits made while the request was
      // in flight stay in the editor and stay unsaved.
      savedSnapshot.current = snapshot(test);
      setTest(current => current ? { ...current, status: status || current.status } : current); setMessage(p.saved);
      setBatch(null); // links made before these edits give the old version
      // The links now may be older than the test. The edits are stored even if this cannot be checked.
      const stored = await api<{ links: LinkRow[] }>(`/api/tests/${id}/share`).catch(() => null);
      if (stored) setLinks(stored.links);
      if (stored?.links.some(isOutdated)) setMessage(current => current === p.saved ? p.savedOldLinks : current);
      return true;
    } catch (cause) { setError(err(cause, p.saveFailed)); return false; }
    finally { setBusy(false); }
  }
  const deadlineInput = useRef<HTMLInputElement>(null);
  const deadlinePast = !canStartAttempt(settings.deadline_at);
  const chosen = chosenClasses(classes, selectedClassId, moreClassIds);
  const several = chosen.length > 1;
  const wantedLink = { variant_name: variantName, settings };
  const form = JSON.stringify([wantedLink, chosen.map(row => row.id)]);
  // The result stays under the button until the form or the test is changed.
  const shown = several && !dirty && !deadlinePast && batch?.form === form;
  const split = splitClasses(chosen, links, wantedLink, shown ? batch.made : {});
  /** From the form, or with the variant, students and settings of an older link. */
  async function createLink(older?: LinkRow) {
    if (creating.current) return;
    setError(""); setMessage("");
    // Checked again now: the time may have passed since the page was drawn.
    const wanted = older ? older.settings : settings, classId = older ? older.class_id : selectedClassId || null;
    if (!canStartAttempt(wanted?.deadline_at ?? null)) { setError(p.deadlinePast); if (!older) deadlineInput.current?.focus(); return; }
    const allowedStudents = classId
      ? []
      : normalizeEmailAllowlist(older ? wanted?.allowed_students ?? [] : allowedText.split(/[\s,;]+/).filter(Boolean));
    if (!allowedStudents) {
      setError(p.checkEmails);
      return;
    }
    const allowAnyStudent = !classId && allowedStudents.length === 0;
    if (!hasExplicitShareScope(classId, allowedStudents, allowAnyStudent)) {
      setError(p.chooseScope);
      return;
    }
    if (allowAnyStudent && !window.confirm(p.confirmOpenLink)) return;
    creating.current = true;
    try {
      // The server gives students the stored test, so the edits are stored first.
      if (dirty && !await save()) return;
      setBusy(true);
      const create = (class_id: string | null) => api<{ url: string }>(`/api/tests/${id}/share`, { method: "POST", body: JSON.stringify({ variant_name: older?.variant_name ?? variantName, class_id, allow_any_student: allowAnyStudent, settings: { ...wanted, allowed_students: allowedStudents } }) });
      if (!older && several) {
        const result = await linkClasses(chosen, wantedLink, async () => (await api<{ links: LinkRow[] }>(`/api/tests/${id}/share`)).links, async class_id => (await create(class_id)).url);
        setLinks(result.links); setBatch({ form, made: result.made });
        const { ready, missing } = splitClasses(chosen, result.links, wantedLink, result.made);
        if (missing.length) { setError(`${t.classLinks.missing(missing.join(", "))} ${err(result.failure, p.linkFailed)}`); return; }
        const copied = await navigator.clipboard.writeText(shareMessage(test!, linksForMessage(ready))).then(() => true).catch(() => false);
        setMessage(`${t.classLinks.ready(ready.map(row => row.name).join(", "))} ${copied ? t.classLinks.copied : t.classLinks.copyManually}`);
        return;
      }
      const { url } = await create(classId);
      const copied = await navigator.clipboard.writeText(url).then(() => true).catch(() => false);
      setMessage(copied ? p.linkCreated(url) : p.linkCreatedManual(url)); await refresh();
    } catch (cause) { setError(err(cause, p.linkFailed)); }
    finally { setBusy(false); creating.current = false; }
  }
  async function toggleLink(link: LinkRow) {
    setError(""); setMessage("");
    try { await api(`/api/links/${link.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !link.is_active }) }); await refresh(); }
    catch (cause) { setError(err(cause, p.linkToggleFailed)); }
  }
  async function saveManualReview(attemptId: string) {
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/api/tests/${id}/attempts/review`, {
        method: "PATCH",
        body: JSON.stringify({ attempt_id: attemptId, percentage: Number(reviewScores[attemptId]) }),
      });
      setReviewScores(current => { const next = { ...current }; delete next[attemptId]; return next; });
      await refresh();
      setMessage(p.reviewSaved);
    } catch (cause) { setError(err(cause, p.reviewFailed)); }
    finally { setBusy(false); }
  }
  async function resetAttempt(attempt: Attempt) {
    if (!window.confirm(p.confirmReset(attempt.student_name))) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await api(`/api/tests/${id}/attempts/reset`, { method: "POST", body: JSON.stringify({ attempt_id: attempt.id }) });
      await refresh();
      setMessage(p.resetDone);
    } catch (cause) { setError(err(cause, p.resetFailed)); }
    finally { setBusy(false); }
  }

  const creating = useRef(false); // set at once, unlike `busy`: a double click must not create two tests or links
  /** Creates a draft from this test in one request and opens it. */
  async function createFrom(action: "duplicate" | "mistakes", failed: string, questions?: QuestionRef[]) {
    if (creating.current || !canLeave()) return;
    creating.current = true; setBusy(true); setError(""); setMessage("");
    try {
      const copy = await api<{ id: string }>(`/api/tests/${id}/${action}`, { method: "POST", ...(questions ? { body: JSON.stringify({ questions }) } : {}) });
      router.push(`/tests/${copy.id}`);
    } catch (cause) { setError(err(cause, failed)); setBusy(false); creating.current = false; }
  }
  /** Downloads the whole test, with its answers, as a file that another teacher opens at /create/file. */
  async function giveToColleague() {
    if (!test || creating.current || !window.confirm(t.testFile.confirm(hasPrivateMaterial(test), dirty))) return;
    creating.current = true; setError(""); setMessage("");
    try {
      // The file holds what is on the page, so the edits are stored first, as before creating a link.
      if (dirty && !await save()) return;
      const text = writeTestFile(test);
      if (!text) { setError(t.testFile.failed); return; }
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = testFileName(test, t.testFile.fileNote); anchor.click();
      // Phones may start reading the file a little later.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      // That older links still open the old version stays in sight.
      setMessage(current => current === p.savedOldLinks ? `${t.testFile.done} ${current}` : t.testFile.done);
    } catch { setError(t.testFile.failed); }
    finally { creating.current = false; }
  }

  async function suggestScores() {
    if (!window.confirm(p.suggestNote)) return;
    setSuggesting(true); setError(""); setMessage("");
    try {
      // Attempts with an essay are skipped by the server; page past them a few times.
      let result: { suggestions: Suggestion[]; skipped?: string[] } = { suggestions: [] };
      for (let page = 0; page < 5; page++) {
        result = await api<{ suggestions: Suggestion[]; skipped?: string[] }>(`/api/tests/${id}/attempts/suggest`, { method: "POST", body: JSON.stringify({ exclude: [...Object.keys(suggestions), ...skippedForAi.current] }) });
        skippedForAi.current.push(...(result.skipped ?? []));
        if (result.suggestions.length || !result.skipped?.length) break;
      }
      setSuggestions(current => ({ ...current, ...Object.fromEntries(result.suggestions.map(item => [item.attempt_id, item])) }));
      setMessage(result.suggestions.length ? p.suggestDone(result.suggestions.length) : p.suggestNone);
    } catch (cause) { setError(err(cause, p.suggestFailed)); }
    finally { setSuggesting(false); }
  }
  /** The page of results has no fingerprints of the questions, the full list does. */
  async function loadVersions(linkId: string) {
    if (linkId in linkVersions) return;
    setVersionsFailed(false);
    try {
      const full = () => versionsRequest.current ??= api<AttemptsResponse>(`/api/tests/${id}/attempts?all=true`).finally(() => { versionsRequest.current = null; });
      let { attempts: rows } = await full();
      // The request already under way may be older than the first work of this link: ask once more.
      if (!rows.some(row => row.link_id === linkId)) ({ attempts: rows } = await full());
      setLinkVersions(current => ({ ...current, [linkId]: null, ...Object.fromEntries(rows.map(row => [row.link_id, row.versions ?? null])) }));
    } catch { setVersionsFailed(true); }
  }
  const loadAll = async () => (await api<AttemptsResponse>(`/api/tests/${id}/attempts?all=true`)).attempts;
  async function toggleAnalytics() {
    if (allAttempts) { setAllAttempts(null); return; }
    setAnalyticsBusy(true); setError(""); setMessage("");
    try { setAllAttempts((await api<AttemptsResponse>(`/api/tests/${id}/attempts?all=true`)).attempts); }
    catch (cause) { setError(err(cause, p.analyticsFailed)); }
    finally { setAnalyticsBusy(false); }
  }
  async function exportCsv() {
    setExporting(true); setError(""); setMessage("");
    let exportRows = attempts;
    try { exportRows = (await api<AttemptsResponse>(`/api/tests/${id}/attempts?all=true`)).attempts; }
    catch (cause) { setError(err(cause, p.exportFailed)); setExporting(false); return; }
    const headers = p.csvHeaders;
    const csv = [headers, ...exportRows.map(a => [a.csv_student_name ?? a.student_name, a.csv_student_email ?? "", variantLabel(a.variant_name, t), a.percentage == null ? p.awaitingReview : String(a.percentage).replace(".", ","), writtenTest && a.percentage !== null ? schoolGrade(a.percentage) : "", date(a.submitted_at, "dateTime"), a.integrity?.leaves ?? "", a.integrity?.away_seconds ?? "", a.integrity?.pastes ?? "", a.integrity?.copies ?? "", a.integrity ? (a.integrity.auto_submitted ? p.csvYes : p.csvNo) : ""])]
      .map(row => row.map(csvCell).join(";")).join("\n"); // semicolons and a decimal comma, as in the other files for Excel
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = progressFileName(`${p.journal} ${saved.title}`, "", formatDate("ru", new Date())); anchor.click();
    // Phones may start reading the file a little later.
    setTimeout(() => URL.revokeObjectURL(url), 60_000); setExporting(false);
  }
  const currentVariant = test?.variants?.[variantName];
  const variantTabs = useRef<HTMLDivElement>(null);
  const fourVariants = useMemo(() => currentVariant && Object.keys(test!.variants).length === 1 ? makeVariants(currentVariant) : null, [test?.variants]);
  const board = boardQuestions(currentVariant?.questions ?? []);
  const offersBoard = currentVariant?.questions.some(question => !isWrittenType(question.type)); // written works alone have nothing for the board
  const allQuestions = test ? Object.values(test.variants).flatMap(variant => variant.questions) : [];
  // Written works are marked 2–5 as in school; the percentage stays beside it.
  const scoreLabel = (percentage: number | null) => percentage === null ? p.awaitingReview : writtenTest ? t.written.resultGrade(schoolGrade(percentage), percentage) : `${percentage}%`;
  const questionOf = (attempt: Attempt, questionId: string) => saved.variants[attempt.variant_name]?.questions.find(item => item.id === questionId);
  const rowsOf = (attempt: Attempt) => journalRows(attempt, saved.variants[attempt.variant_name]?.questions ?? [], linkVersions[attempt.link_id]);
  // Sticks to the top of the screen on every tab: the pressed button may be far below the start of the page.
  const notice = (error || message) && <div className="page-notice">{error && <div className="error" role="alert">{error}</div>}{message && <div className="success" role="status">{message}</div>}<button type="button" className="btn" onClick={() => { setError(""); setMessage(""); }}>{p.qrClose}</button></div>;
  return <div className="wrap"><TeacherHeader current="tests" canLeave={canLeave} />
    {!test ? <div className="panel">{error || p.loading}</div> : <><section className="page-head"><div className="eyebrow">{p.eyebrow(t.status[test.status])}</div><h1>{test.title}</h1><div className="row head-meta">{testMeta(test) ? <p className="muted">{testMeta(test)}</p> : <span />}<div className="without-ai"><button type="button" className="btn" disabled={busy} onClick={() => void createFrom("duplicate", p.duplicateFailed)}>{p.duplicate}</button><button type="button" className="btn" disabled={busy || Boolean(regenerating)} onClick={() => void giveToColleague()}>{t.testFile.give}</button><Link className="btn" href={`/tests/${id}/print`} onClick={event => { if (!canLeave()) event.preventDefault(); }}>{p.printTest}</Link></div></div></section>
      <div ref={toolbar} className={tab === "review" ? "toolbar save-bar" : "toolbar"}><div className="tabs">{[["review",p.tabReview],["share",p.tabShare],["results",p.tabResults]].map(([value,label]) => <button className={tab === value ? "active" : ""} key={value} onClick={() => { setTab(value); setMessage(""); }}>{label}</button>)}</div>{tab === "review" && <div className="row save-actions"><span className={dirty || offer ? "save-state dirty" : "save-state"} role="status">{dirty || offer ? p.unsaved : p.allSaved}</span><button className={dirty ? "btn primary" : "btn"} disabled={busy || !dirty || Boolean(regenerating)} onClick={() => save()}>{p.save}</button>{test.status === "draft" && <button className="btn primary" disabled={busy || Boolean(offer) || Boolean(regenerating)} onClick={() => save("published")}>{p.publish}</button>}{test.status === "published" && <button className="btn ghost" disabled={busy || Boolean(offer) || Boolean(regenerating)} onClick={() => { if (window.confirm(p.confirmArchive)) void save("archived"); }}>{p.archive}</button>}{test.status === "archived" && <button className="btn primary" disabled={busy || Boolean(offer) || Boolean(regenerating)} onClick={() => save("published")}>{p.restore}</button>}</div>}{tab === "review" && notice}</div>
      {tab !== "review" && notice}
      {tab !== "results" && offer && <DraftOffer draft={offer} saved={saved} announce={announce} onRestore={() => settleOffer(true)} onDiscard={() => settleOffer(false)} />}
      {tab !== "results" && <div className="tabs" ref={variantTabs} style={{ marginBottom: 18 }}>{Object.keys(test.variants).map(name => <button key={name} className={variantName === name ? "active" : ""} onClick={() => { setVariantName(name); announce(""); }}>{variantLabel(name, t)}</button>)}</div>}
      <p className="sr-only" role="status"><span key={announcement.count}>{announcement.text}</span></p>
      {tab === "review" && currentVariant && <fieldset className="editor-fields" disabled={Boolean(offer)} aria-describedby={offer ? "draft-offer" : undefined}>{search.has("sample") && test.status === "draft" && <p className="notice small" style={{ margin: 0 }}>{p.sampleHint}</p>}<div className="panel"><label className="field">{p.testTitle}<input ref={titleInput} value={test.title} aria-invalid={titleMissing} onChange={e => { setTest({ ...test, title: e.target.value }); setMessage(""); if (error === titleError) setError(""); }} /></label><div className="row review-actions"><p className="muted small">{p.reviewHint}</p><button type="button" className="btn" ref={previewButton} disabled={!currentVariant.questions.length} onClick={() => openPreview("student")}>{p.previewOpen}</button>{offersBoard && <button type="button" className="btn" ref={boardButton} disabled={!board.items.length} onClick={() => openPreview("board")}>{p.boardRun}</button>}</div>{offersBoard && board.skipped.length > 0 && <p className="muted small board-note">{p.boardSkipped(board.skipped.join(", "), board.skipped.length > 1)}</p>}{fourVariants && <div className="row review-actions"><p className="muted small">{p.fourVariantsLead}</p><button type="button" className="btn" disabled={busy || Boolean(regenerating)} onClick={addVariants}>{p.fourVariants}</button></div>}<TestCheck t={t} questions={currentVariant.questions} variant={variantLabel(variantName, t)} disabled={busy || Boolean(regenerating)} onFixLetters={fixAllLetters} /></div><SourcesPanel variant={currentVariant} t={t} />{currentVariant.assessment ? <RubricEditor t={t} variant={currentVariant} edit={mutator => editVariant(v => { if (v.assessment) mutator(v.assessment); })} /> : Object.values(test.variants).some(v => v.assessment) && <p className="notice small">{p.rubricMissing}</p>}{currentVariant.questions.map((question, index) => <QuestionEditor key={question.id} t={t} question={question} index={index} count={currentVariant.questions.length} canDelete={currentVariant.questions.length > 1} regenerating={regenerating === question.id} disabled={busy || Boolean(regenerating)} edit={mutator => editVariant(v => mutator(v.questions[index]))} onMove={step => shiftQuestion(question.id, index, step)} onDuplicate={() => copyQuestion(question.id, index)} onDelete={() => { if (window.confirm(p.confirmDeleteQuestion)) editVariant(v => { v.questions.splice(index, 1); if (v.assessment) v.assessment.rows = v.assessment.rows.filter(row => row.task !== index + 1).map(row => row.task > index + 1 ? { ...row, task: row.task - 1 } : row); }); }} onRegenerate={() => void regenerateQuestion(question)} />)}<div className="panel row add-question"><label className="field">{p.newQuestionType}<select value={newType} onChange={e => setNewType(e.target.value as QuestionType)}><option value="multiple_choice">{t.create.typeMultipleChoice}</option><option value="true_false">{t.create.typeTrueFalse}</option><option value="short_answer">{t.create.typeShortAnswer}</option><option value="matching">{t.create.typeMatching}</option><option value="multiple_select">{t.create.typeMultipleSelect}</option><option value="ordering">{t.create.typeOrdering}</option><option value="problem">{t.create.typeProblem}</option><option value="dictation">{t.create.typeDictation}</option><option value="essay">{t.create.typeEssay}</option></select></label><button type="button" className="btn" disabled={busy || currentVariant.questions.length >= MAX_QUESTIONS} onClick={() => editVariant(v => { v.questions.push(blankQuestion(newType, test.language, manualId())); })}>{p.addQuestion}</button></div>
        {currentVariant.questions.some(question => !isWrittenType(question.type) && question.type !== "problem") && <PasteQuestions t={t} text={pasted} onText={setPasted} room={MAX_QUESTIONS - currentVariant.questions.length} disabled={busy} onAdd={addPasted} />}
        {currentVariant.questions.some(question => !isWrittenType(question.type)) && <TakeQuestions test={test} variantName={variantName} taken={taken} onTaken={setTaken} disabled={busy} onAdd={addTaken} />}</fieldset>}
      {tab === "results" && totalPages < 0 ? <div className="panel stack">{resultsError ? <><div className="error" role="alert">{resultsError}</div><button className="btn" style={{ justifySelf: "start" }} onClick={refresh}>{p.refresh}</button></> : <p role="status" style={{ margin: 0 }}>{t.common.loading}</p>}</div> : <>
      {tab === "share" && <div className="grid cols-2"><div className="panel stack"><h3>{p.newLink(variantLabel(variantName, t))}</h3>{test.status !== "published" ? <div className="notice">{p.publishFirst}</div> : <><p className="small muted">{p.shareLead}</p><fieldset className="editor-fields" disabled={busy}><div className="eyebrow settings-group">{p.whoTakes}</div><label className="field">{p.audience}<select value={selectedClassId} onChange={e => { setSelectedClassId(e.target.value); setMoreClassIds([]); }}><option value="">{p.audienceEmails}</option>{classes.filter(row => row.is_active).map(row => <option key={row.id} value={row.id}>{row.name} ({row.web_class_members.length})</option>)}</select></label>{otherClasses(classes, selectedClassId).length > 0 && <MoreClasses classes={otherClasses(classes, selectedClassId)} ids={moreClassIds} onChange={setMoreClassIds} />}{selectedClassId ? <div className="notice">{several ? t.classLinks.access(chosen.map(row => row.name).join(", ")) : p.classOnly(classes.find(row => row.id === selectedClassId)?.name || "")}{classes.find(row => row.id === selectedClassId)?.web_class_members.length === 0 && <p className="error" style={{ marginTop: 10 }}>{p.classEmpty}</p>}</div> : <><label className="field">{p.allowed}<textarea value={allowedText} onChange={e => setAllowedText(e.target.value)} placeholder={p.allowedPlaceholder} /></label><p className="muted small">{p.allowedHint}</p></>}{classLoadError && <div className="notice">{classLoadError} <Link href="/classes">{p.openClasses}</Link></div>}<div className="eyebrow settings-group">{p.time}</div><div className="grid cols-2"><label className="field">{p.timer}<input type="number" min={0} max={240} value={settings.timer_minutes} onChange={e => setSettings({ ...settings, timer_minutes: Number(e.target.value) })} /></label><label className="field">{p.deadline}<input ref={deadlineInput} type="datetime-local" lang={intl} min={localInputValue(Date.now() + 60000)} aria-invalid={deadlinePast} aria-describedby={deadlinePast ? "deadline-past" : undefined} value={settings.deadline_at ? localInputValue(Date.parse(settings.deadline_at)) : ""} onChange={e => setSettings({ ...settings, deadline_at: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label></div>{settings.deadline_at && (deadlinePast ? <p className="error small" id="deadline-past">{p.deadlinePast}</p> : <p className="muted small">{p.closesAt(date(settings.deadline_at, "dayTimeLong"))}</p>)}{settings.timer_minutes > 0 && <p className="notice small">{p.timerNote}</p>}<div className="eyebrow settings-group">{p.howTaken}</div><label className="option"><input type="checkbox" checked={settings.strict_mode} onChange={e => setSettings({ ...settings, strict_mode: e.target.checked, ...(e.target.checked ? { one_question_at_a_time: true } : {}) })} />{p.strict}</label>{settings.strict_mode && <div className="stack strict-settings"><div className="grid cols-2"><label className="field">{p.leaveLimit}<select value={settings.leave_limit === null ? "off" : String(settings.leave_limit)} onChange={e => setSettings({ ...settings, leave_limit: e.target.value === "off" ? null : Number(e.target.value) })}><option value="0">{p.leaveImmediately}</option><option value="1">{p.leaveAfter(2)}</option><option value="2">{p.leaveAfter(3)}</option><option value="3">{p.leaveAfter(4)}</option><option value="off">{p.leaveOff}</option></select></label><label className="field">{p.questionSeconds}<input type="number" min={0} max={600} step={5} value={settings.question_seconds} onChange={e => setSettings({ ...settings, question_seconds: Number(e.target.value) })} /></label></div><label className="option"><input type="checkbox" checked={settings.require_fullscreen} onChange={e => setSettings({ ...settings, require_fullscreen: e.target.checked })} />{p.requireFullscreen}</label>{settings.require_fullscreen && <p className="muted small">{p.fullscreenNote}</p>}<p className="notice small">{p.strictNote}</p>{writtenTest && <p className="notice small">{t.written.strictNote}</p>}</div>}<label className="option"><input type="checkbox" checked={settings.randomize} onChange={e => setSettings({ ...settings, randomize: e.target.checked })} />{p.randomize}</label><label className="option"><input type="checkbox" checked={settings.one_question_at_a_time || settings.strict_mode} disabled={settings.strict_mode} onChange={e => setSettings({ ...settings, one_question_at_a_time: e.target.checked })} />{p.oneByOne}</label>{settings.one_question_at_a_time && !settings.strict_mode && <p className="muted small">{p.oneByOneHint}</p>}<label className="option"><input type="checkbox" checked={settings.reveal_score} onChange={e => setSettings({ ...settings, reveal_score: e.target.checked })} />{p.revealScore}</label><label className="option"><input type="checkbox" checked={settings.reveal_answers} onChange={e => setSettings({ ...settings, reveal_answers: e.target.checked })} />{p.revealAnswers}</label>{settings.reveal_answers && <p className="notice small">{p.revealAnswersNote}</p>}</fieldset>{dirty && <p className="notice small" id="unsaved-link">{p.unsavedLink}</p>}{several && !dirty && !shown && (split.ready.length > 0 || split.other.length > 0) && <p className="notice small">{[split.ready.length && t.classLinks.same(split.ready.map(row => row.name).join(", ")), split.other.length && t.classLinks.other(split.other.join(", "))].filter(Boolean).join(" ")}</p>}<button className="btn primary" aria-describedby={offer ? "draft-offer" : dirty ? "unsaved-link" : undefined} onClick={() => void createLink()} disabled={busy || Boolean(offer) || Boolean(regenerating) || (Boolean(selectedClassId) && !classes.some(row => row.id === selectedClassId && row.is_active)) || (Boolean(selectedClassId) && !classes.find(row => row.id === selectedClassId)?.web_class_members.length)}>{regenerating ? p.regenerating : several ? dirty ? t.classLinks.saveAndCreate : t.classLinks.create : dirty ? p.saveAndCreateLink : p.createLink}</button>{shown && <ClassLinks test={{ ...test, title: saved.title }} ready={split.ready} missing={split.missing} />}</>}</div><div className="panel"><h3>{p.activeLinks}</h3>{links.length ? links.map(link => <div className="list-item" key={link.id}><div className="row"><b>{variantLabel(link.variant_name, t)}</b><span className="row" style={{ gap: 6 }}>{link.settings?.strict_mode && <span className="pill">{p.strictPill}</span>}<span className="pill">{{ open: p.linkOpen, closed: p.linkClosed, expired: p.linkExpired }[linkState(link)]}</span></span></div><p className="small muted">{date(link.created_at, "dateTime")}{link.class_id ? p.linkClass(classes.find(row => row.id === link.class_id)?.name || p.linkClassFallback) : p.linkNoClass}</p><LinkLimits settings={link.settings} /><p className="small"><a href={link.url} target="_blank" rel="noreferrer">{link.url}</a></p>
        {isOutdated(link) && <div className="notice small" style={{ marginBottom: 14 }}><p id={`outdated-${link.id}`}><b>{p.linkOutdated(link.outdated!)}</b></p><p>{p.linkOutdatedHint}</p>{dirty && <p>{p.unsavedLink}</p>}<button type="button" className="btn" aria-describedby={`outdated-${link.id}`} disabled={busy || Boolean(offer) || Boolean(regenerating)} onClick={() => void createLink(link)}>{p.linkRenew}</button></div>}
        <div className="row" style={{ flexWrap: "wrap" }}><button className="btn" onClick={() => navigator.clipboard.writeText(link.url).then(() => setMessage(p.copied)).catch(() => setError(p.copyFailed))}>{p.copy}</button>{link.is_active && <button className="btn" onClick={() => setQrLink(link)}>{p.showQr}</button>}<button className="btn ghost" onClick={() => toggleLink(link)}>{link.is_active ? p.closeLink : p.openLink}</button></div>{test.status === "published" && link.is_active && canStartAttempt(link.settings?.deadline_at) && <ShareMessage test={{ ...test, title: saved.title }} link={link} />}</div>) : <p className="muted">{p.noLinks}</p>}</div></div>}
      {tab === "results" && <div className="stack">{resultsError && <div className="error" role="alert">{resultsError}<p className="small">{p.resultsStale}</p></div>}<div className="panel kpi-row"><div><div className="metric">{summary.count}</div><div className="muted small">{p.submittedCount}</div></div><div><div className="metric">{summary.graded_count ? `${summary.average}%` : "—"}</div><div className="muted small">{summary.graded_count ? p.averageChecked(summary.graded_count) : p.average}</div></div><div><div className="metric">{summary.pending_review}</div><div className="muted small">{p.pendingReview}</div></div><div className="kpi-refresh"><button className="btn" onClick={refresh}>{p.refresh}</button><p className="muted small">{p.autoRefresh}</p></div></div>{resultsPage === 0 && links.some(link => link.class_id) && <NotSubmitted t={t} test={{ ...test, title: saved.title }} links={links} pageClasses={classes} attempts={attempts} count={summary.count} fresh={fresh} failed={Boolean(resultsError)} />}{summary.count > 0 && <div className="panel stack"><div className="row"><h3 style={{ margin: 0 }}>{p.analytics}</h3><button className="btn" disabled={analyticsBusy} aria-expanded={Boolean(allAttempts)} onClick={() => void toggleAnalytics()}>{analyticsBusy ? p.analyticsLoading : allAttempts ? p.analyticsHide : p.analyticsShow}</button></div>{allAttempts && <ClassCompare t={t} variants={saved.variants} attempts={allAttempts} links={links} classes={classes} failed={classLoadError} />}{allAttempts && <ClassAnalytics t={t} test={saved} attempts={allAttempts} links={links} load={async () => { const rows = await loadAll(); setAllAttempts(current => current && rows); return rows; }} busy={busy} onMistakesTest={questions => void createFrom("mistakes", p.mistakesFailed, questions)} />}</div>}{summary.graded_count > 0 && <ClassReport test={{ ...test, ...saved }} revision={`${summary.count}/${summary.graded_count}/${summary.average}`} load={loadAll} onLoad={rows => setAllAttempts(current => current && rows)} />}{summary.count > 0 && <SorAnalysis test={{ ...test, ...saved }} links={links} load={loadAll} typed={sorTyped} onType={(key, value) => setSorTyped(current => ({ ...current, [key]: value }))} />}{summary.count > 0 && <MarkList test={saved} links={links} revision={`${summary.count}/${summary.graded_count}/${summary.average}`} load={loadAll} />}{summary.count > 0 && <ResultSlips test={{ ...saved, language: test.language }} written={writtenTest} load={loadAll} />}{summary.count > 0 && <MistakeSheets test={{ ...saved, language: test.language }} load={loadAll} />}{summary.count > 0 && <Awards test={{ ...saved, language: test.language, owner_id: test.owner_id }} links={links} load={loadAll} />}
        <PaperReview key={test.id} testId={test.id} test={saved} alone={!summary.count && !resultsError} busy={busy} onMistakesTest={questions => void createFrom("mistakes", p.mistakesFailed, questions)} />
        <div className="panel"><div className="row"><h3>{p.journal}</h3><div className="row" style={{ gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>{summary.pending_review > 0 && allQuestions.some(question => question.type === "short_answer") && <button className="btn" disabled={suggesting} onClick={() => void suggestScores()}>{suggesting ? p.suggesting : p.suggestGrades}</button>}<button className="btn" onClick={() => void exportCsv()} disabled={!attempts.length || exporting || Boolean(resultsError)}>{exporting ? p.exporting : p.export}</button></div></div>{attempts.length ? <div><div className="results-list"><div className="results-head" aria-hidden="true"><span>{p.colStudent}</span><span>{p.colVariant}</span><span>{p.colScore}</span><span>{p.colIntegrity}</span><span>{p.colSubmitted}</span></div>{attempts.map(a => <details className="result-row" key={a.id} onToggle={event => { if (event.currentTarget.open) void loadVersions(a.link_id); }}><summary><span className="result-name">{a.student_name}{a.student_email && <span className="student-email muted small">{a.student_email}</span>}</span><span className="result-variant">{variantLabel(a.variant_name, t)}</span><b className="result-score">{scoreLabel(a.percentage)}</b><span className={a.integrity && (a.integrity.leaves || a.integrity.pastes || a.integrity.auto_submitted) ? "result-integrity integrity-flag" : "result-integrity muted"}>{integrityLabel(t, a.integrity)}</span><span className="result-date muted">{date(a.submitted_at, "dayTime")}</span></summary><div className="result-detail"><button type="button" className="btn small" disabled={busy} onClick={() => resetAttempt(a)}>{p.resetAttempt}</button>{a.integrity && <p className="small">{p.integritySignals(integrityLabel(t, a.integrity))}</p>}{(a.result?.per_question_scoring === "unscored" || a.result?.manually_reviewed_by) && <p className="muted small">{p.manualTotal(rowsOf(a).some(row => row.score !== null && !row.stored.dictation))}</p>}
        {rowsOf(a).some(row => row.unsure) && <p className="muted small">{p.journalUnsure}</p>}
        {linkVersions[a.link_id] === undefined && (versionsFailed
          ? <div className="error small row" role="alert"><span>{p.journalFailed}</span><button type="button" className="btn" onClick={event => { event.currentTarget.closest("details")?.querySelector("summary")?.focus(); void loadVersions(a.link_id); }}>{p.refresh}</button></div>
          : <p className="muted small" role="status">{t.common.loading}</p>)}
        {rowsOf(a).map(row => {
          const { id: questionId, dictation } = row.stored;
          const question = questionOf(a, questionId);
          const hint = a.result.requires_manual_review && suggestions[a.id]?.questions.find(item => item.id === questionId);
          const written = dictation
            ? <DictationCheck t={t} testId={id} attemptId={a.id} questionId={questionId} record={dictation} answer={a.answers[questionId]} locked={Boolean(a.result.manually_reviewed_by)} onSaved={refresh} />
            : question?.type === "essay" ? <EssayScorer t={t} question={question} answer={a.answers[questionId]} onUse={a.result.requires_manual_review && a.result.per_question.length === 1 ? percentage => setReviewScores(current => ({ ...current, [a.id]: String(percentage) })) : undefined} /> : undefined;
          return <AttemptQuestion key={questionId} t={t} row={row} question={question} verdict={questionScoreLabel(t, a, row)} seconds={a.integrity?.question_seconds?.[questionId]} written={written}>
            {hint && <div className="ai-hint small"><b>{p.aiSays(Math.round(hint.score * 100))}</b> {hint.comment}</div>}
          </AttemptQuestion>;
        })}{a.result?.requires_manual_review && <div className="row" style={{ marginTop: 16 }}><label className="field">{p.finalScore}<input type="number" min="0" max="100" value={reviewScores[a.id] ?? ""} onChange={e => setReviewScores(current => ({ ...current, [a.id]: e.target.value }))} /></label>{suggestions[a.id] && <button className="btn" onClick={() => setReviewScores(current => ({ ...current, [a.id]: String(suggestions[a.id].percentage) }))}>{p.useSuggestion(suggestions[a.id].percentage)}</button>}<button className="btn primary" disabled={busy || reviewScores[a.id] === undefined || reviewScores[a.id] === ""} onClick={() => void saveManualReview(a.id)}>{p.saveReview}</button></div>}</div></details>)}</div><div className="row" style={{ justifyContent: "space-between", marginTop: 16 }}><span className="muted small">{p.pageOf(totalPages ? resultsPage + 1 : 0, totalPages, summary.count)}</span><div className="row"><button className="btn" disabled={resultsPage === 0} onClick={() => setResultsPage(page => Math.max(0, page - 1))}>{t.common.back}</button><button className="btn" disabled={resultsPage + 1 >= totalPages} onClick={() => setResultsPage(page => page + 1)}>{t.common.next}</button></div></div></div> : <p className="muted">{resultsError ? p.noFreshData : p.noAttempts}</p>}</div></div>}
      </>}
      {previewing === "student" && currentVariant && <StudentPreview t={t} test={test} startWith={variantName} opener={previewButton} onClose={closePreview} />}
      {previewing === "board" && board.items.length > 0 && <BoardReview t={t} whole items={board.items} variant={Object.keys(test.variants).length > 1 ? variantLabel(variantName, t) : ""} opener={boardButton} onClose={closePreview} />}
      {qrLink && <BoardQr testId={id} link={qrLink} title={saved.title} onClose={() => setQrLink(null)} />}
    </>}
  </div>;
}
