import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearEditDraft, contentMark, hasEditDrafts, hasStoredSession, isOutdatedDraft, pruneEditDrafts, readEditDraft, saveEditDraft } from "../lib/edit-draft.ts";
import { formatDate } from "../lib/i18n/format.ts";

const store = new Map();
const localStorage = {
  get length() { return store.size; },
  key: (i) => [...store.keys()][i] ?? null,
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
};
beforeEach(() => { store.clear(); globalThis.window = { localStorage }; });

const now = Date.parse("2026-12-10T12:00:00Z"), day = 86_400_000;
const question = { id: "q1", type: "multiple_choice", question: "", options: ["1/2", ""], correct_answer: "1/2", explanation: "", skill_tag: "" };
const content = { title: "Дроби", variants: { "Variant A": { title: "Дроби", instructions: "", questions: [question] } } };
const draft = (at = now) => ({ ...content, at, base: "b" });
const KEY = "mugalim_edit_draft:me:t1";

test("unfinished edits come back to their teacher and their test only", () => {
  saveEditDraft("me", "t1", draft());
  assert.deepEqual(readEditDraft("me", "t1", now), draft());
  assert.equal(readEditDraft("other", "t1", now), null);
  assert.equal(readEditDraft("me", "t2", now), null);
  clearEditDraft("me", "t1");
  assert.equal(hasEditDrafts(), false);
});

test("old, broken and differently shaped drafts are not offered", () => {
  saveEditDraft("me", "t1", draft());
  assert.equal(readEditDraft("me", "t1", now + 8 * day), null);
  const withQuestion = change => ({ ...draft(), variants: { "Variant A": { ...content.variants["Variant A"], questions: [{ ...question, ...change }] } } });
  for (const value of ["{", "null", "[]", "1", ...[
    { ...draft(), at: "today" }, { ...draft(), base: undefined }, { ...draft(), title: null }, { ...draft(), variants: {} }, { ...draft(), variants: [] },
    { ...draft(), variants: { "Variant A": null } }, { ...draft(), variants: { "Variant A": { title: "" } } },
    withQuestion({ options: "1/2" }), withQuestion({ options: [null] }), withQuestion({ id: 1 }), withQuestion({ pairs: [{}] }), withQuestion({ criteria: [null] }),
  ].map(item => JSON.stringify(item))]) {
    store.set(KEY, value);
    assert.equal(readEditDraft("me", "t1", now), null, value);
  }
  pruneEditDrafts("me", now);
});

test("full or blocked storage never throws, and a huge draft is not kept", () => {
  saveEditDraft("me", "t1", { ...draft(), title: "x".repeat(500_001) });
  assert.equal(store.size, 0);
  const fail = () => { throw new Error("QuotaExceededError"); };
  for (const broken of [{ localStorage: { ...localStorage, setItem: fail } }, { get localStorage() { return fail(); } }]) {
    globalThis.window = broken;
    saveEditDraft("me", "t1", draft());
    assert.equal(readEditDraft("me", "t1", now), null);
    clearEditDraft("me", "t1"); pruneEditDrafts("me", now);
    assert.equal(hasEditDrafts(), false);
  }
});

test("only the five newest drafts stay", () => {
  for (let i = 0; i < 7; i += 1) saveEditDraft("me", `t${i}`, draft(now + i));
  assert.deepEqual([...store.keys()].sort(), [2, 3, 4, 5, 6].map(i => `mugalim_edit_draft:me:t${i}`));
});

test("another teacher's, expired and unreadable drafts go; after signing out all do, and nothing else", () => {
  store.set("mugalim_lang", "kk");
  store.set(KEY, JSON.stringify(draft(now - day)));
  store.set("mugalim_edit_draft:me:t2", JSON.stringify(draft(now - 8 * day)));
  store.set("mugalim_edit_draft:me:t3", "{");
  store.set("mugalim_edit_draft:someone:t1", JSON.stringify(draft()));
  pruneEditDrafts("me", now);
  assert.deepEqual([...store.keys()].sort(), [KEY, "mugalim_lang"].sort());
  pruneEditDrafts("", now);
  assert.deepEqual([...store.keys()], ["mugalim_lang"]);
});

test("the mark of the saved test does not depend on what the database rearranges", () => {
  const { id, ...rest } = question;
  const stored = { variants: { "Variant A": { questions: [{ ...rest, id }], instructions: "", title: "Дроби" } }, title: " Дроби " };
  assert.equal(contentMark(stored), contentMark(content));
  assert.notEqual(contentMark({ ...content, title: "Дроби 2" }), contentMark(content));
  const two = structuredClone(content);
  two.variants["Variant A"].questions[0].options.reverse();
  assert.notEqual(contentMark(two), contentMark(content));
});

test("the time of the draft is short in every language", () => {
  for (const locale of ["ru", "kk", "en"]) assert.equal(formatDate(locale, new Date(2026, 11, 10, 14, 20), "time"), "14:20");
});

test("a matching question without a correct answer field is offered too", () => {
  const matching = { id: "q1", type: "matching", question: "Соедините", pairs: [{ left: "a", right: "b" }] };
  const edited = { ...draft(), variants: { "Variant A": { ...content.variants["Variant A"], questions: [matching] } } };
  saveEditDraft("me", "t1", edited);
  assert.deepEqual(readEditDraft("me", "t1", now), edited);
});

test("edits that could not be kept take the older draft with them", () => {
  saveEditDraft("me", "t1", draft());
  saveEditDraft("me", "t1", { ...draft(), title: "x".repeat(500_001) });
  assert.equal(store.size, 0);
  saveEditDraft("me", "t1", draft());
  globalThis.window = { localStorage: { ...localStorage, get length() { return store.size; }, setItem() { throw new Error("QuotaExceededError"); } } };
  saveEditDraft("me", "t1", draft(now + 1));
  assert.equal(store.size, 0);
});

test("the teacher's own save on its way is not a change by someone else", () => {
  const sent = { ...content, title: "Дроби 2" }, other = { ...content, title: "Дроби 3" };
  const edited = { ...draft(), base: contentMark(content), sent: contentMark(sent) };
  assert.deepEqual([content, sent, other].map(saved => isOutdatedDraft(edited, saved)), [false, false, true]);
  assert.equal(isOutdatedDraft({ ...draft(), base: contentMark(content) }, sent), true);
});

test("a stored session is told from a missing one", () => {
  assert.equal(hasStoredSession(), false);
  store.set("sb-abc-auth-token-code-verifier", "x");
  assert.equal(hasStoredSession(), false);
  store.set("sb-abc-auth-token", "{}");
  assert.equal(hasStoredSession(), true);
});
