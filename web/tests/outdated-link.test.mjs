import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { outdatedQuestions } from "../lib/outdated-link.ts";

const question = (id, extra = {}) => ({ id, type: "multiple_choice", question: `Question ${id}?`, options: ["one", "two"], correct_answer: "one", explanation: "Because", skill_tag: "topic", ...extra });
const problem = { ...question("p"), type: "problem", options: undefined, correct_answer: "", question: "{v} m/s for 8 s?", variables: [{ name: "v", min: 5, max: 20 }], formula: "v*8", unit: "m" };
const dictation = { ...question("d"), type: "dictation", options: undefined, correct_answer: "One two three", dictation_mode: "dictation" };
const essay = { ...question("e"), type: "essay", options: undefined, correct_answer: "notes", criteria: [{ name: "Ideas", points: 5 }] };
const given = { title: "Variant A", instructions: "Read carefully", questions: [question("q1"), question("q2"), problem, dictation, essay] };
const plain = { randomize: false, reveal_answers: false }, shuffled = { ...plain, randomize: true }, revealed = { ...plain, reveal_answers: true };
const edit = (change, variant = given) => { const copy = structuredClone(variant); change(copy); return copy; };
const differ = (change, settings = plain, variant = given) => outdatedQuestions(variant, edit(change, variant), settings);

test("a fresh link is not outdated, whatever order the database returns the keys in", () => {
  const reversed = (value) => Array.isArray(value) ? value.map(reversed) : value && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reversed(item)])) : value;
  for (const settings of [plain, shuffled, revealed]) {
    assert.equal(differ(() => {}, settings), null);
    assert.equal(outdatedQuestions(JSON.parse(JSON.stringify(given)), reversed(given), settings), null);
  }
});

test("what students do not see and are not graded by gives no warning", () => {
  assert.equal(differ((v) => {
    v.title = "Another name"; v.instructions += " "; v.sources = [{ label: "Book" }]; v.source_text = "text";
    Object.assign(v.questions[0], { question: " Question q1? ", explanation: "Other", skill_tag: "x", bloom_level: "knowledge", source_reference: "p. 3", correct_answers: [], unit: "" });
    Object.assign(v.questions[2], { tolerance: 1, answer_kind: "number" }); v.questions[2].variables[0].step = 1;
    v.questions[3].grade_norms = undefined;
    Object.assign(v.questions[4], { correct_answer: "other notes", min_words: 0 });
  }), null);
  // The same question added again under another id.
  assert.equal(differ((v) => { v.questions[0].id = "new"; }), null);
});

test("every change of a text, an option or the key counts once per question", () => {
  const changes = [
    (v) => { v.questions[0].question = "New?"; },
    (v) => { v.questions[0].options[1] = "three"; },
    (v) => { v.questions[0].correct_answer = "two"; },
    (v) => { v.questions[2].variables[0].max = 30; },
    (v) => { v.questions[2].formula = "v*9"; },
    (v) => { v.questions[2].tolerance = 0; },
    (v) => { v.questions[3].correct_answer = "One two four"; },
    (v) => { v.questions[3].grade_norms = { five: { total: 9 } }; },
    (v) => { v.questions[4].criteria[0].points = 6; },
    (v) => { v.questions[4].min_words = 100; },
  ];
  for (const change of changes) for (const settings of [plain, shuffled]) assert.equal(differ(change, settings), 1, change.toString());
  assert.equal(differ((v) => { v.questions[0].correct_answer = "two"; v.questions[1].question = "New?"; }), 2);
  assert.equal(differ((v) => { v.questions[0].explanation = "Other"; }, revealed), 1);
});

test("added, removed and replaced questions are counted", () => {
  assert.equal(differ((v) => { v.questions.push(question("q9")); }), 1);
  assert.equal(differ((v) => { v.questions.splice(0, 2); }), 2);
  assert.equal(differ((v) => { v.questions[0] = question("q9"); }), 1);
  assert.equal(differ((v) => { v.questions.push({ ...v.questions[0], id: "copy" }); }), 1);
});

test("an order students never see is no difference on a shuffled link", () => {
  const reorder = (v) => { v.questions.reverse(); }, options = (v) => { v.questions[0].options.reverse(); };
  assert.equal(differ(reorder), 0);
  assert.equal(differ(reorder, shuffled), null);
  assert.equal(differ(options), 1);
  assert.equal(differ(options, shuffled), null);
  const ordering = { ...given, questions: [{ ...question("o"), type: "ordering", options: undefined, items: ["a", "b", "c"] }] };
  assert.equal(differ((v) => { v.questions[0].items.reverse(); }, shuffled, ordering), 1);
});

test("instructions and points alone are a difference without a number of questions", () => {
  const table = edit((v) => { v.assessment = { kind: "sor", rows: v.questions.map((_, i) => ({ task: i + 1, criterion: "c", descriptor: "d", points: 1 })) }; });
  for (const settings of [plain, shuffled]) {
    assert.equal(differ((v) => { v.instructions = "Hurry"; }, settings), 0);
    assert.equal(differ((v) => { v.assessment.rows[0].points = 3; }, settings, table), 0);
    assert.equal(differ((v) => { v.assessment.rows[0].descriptor = "other"; }, settings, table), null);
    assert.equal(outdatedQuestions(given, table, settings), null);
  }
});

// Valid for students, though the fields hold values of a wrong type.
const odd = { title: "Variant A", instructions: 5, questions: [{ ...question("s"), type: "short_answer", options: "x", pairs: "x", variables: [null], correct_answers: 7, criteria: 1, min_words: "x", explanation: 3 }, dictation] };

test("oddly typed stored data is compared, not thrown at", () => {
  for (const settings of [plain, shuffled, revealed]) {
    assert.equal(differ(() => {}, settings, odd), null);
    assert.equal(differ((v) => { v.questions[0].correct_answer = "two"; }, settings, odd), 1);
    assert.equal(differ((v) => { v.instructions = "Hurry"; }, settings, odd), 0);
    for (const value of ["x", 5, true, {}, [null], null]) assert.doesNotThrow(() => differ((v) => {
      v.instructions = value; for (const key of ["options", "pairs", "items", "variables", "correct_answers", "criteria", "grade_norms", "explanation", "unit"]) v.questions[0][key] = value;
    }, settings, odd));
  }
});

// GET /api/tests/[id]/share with a mocked database.
const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => ({ id: 't1', role: 'teacher', accessToken: 'x' }); export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = () => globalThis.shareDb;"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { GET } = await import("../app/api/tests/[id]/share/route.ts");
async function load(links, row) {
  const asked = [];
  // Only reading is possible here: a write would throw.
  globalThis.shareDb = { from: (table) => {
    const query = { select: () => query, eq: (...args) => { asked.push([table, ...args]); return query; }, order: async () => ({ data: links, error: null }), maybeSingle: async () => row };
    return query;
  } };
  const request = Object.assign(new Request("http://x"), { nextUrl: new URL("http://x") });
  const response = await GET(request, { params: Promise.resolve({ id: "test1" }) });
  assert.equal(response.status, 200);
  return { links: (await response.json()).links, asked };
}

test("the teacher gets a number for open outdated links only, and never the stored questions", async () => {
  const link = (id, extra = {}) => ({ id, token: id, variant_name: "Variant A", variant_snapshot: given, settings: { randomize: true }, is_active: true, created_at: "", class_id: null, ...extra });
  const saved = edit((v) => { v.questions[0].correct_answer = "two"; });
  const rows = [link("old"), link("fresh", { variant_snapshot: saved }), link("closed", { is_active: false }), link("expired", { settings: { deadline_at: "2020-01-01T00:00:00Z" } }),
    link("legacy", { variant_snapshot: null }), link("broken", { variant_snapshot: { title: "x" } }), link("gone", { variant_name: "Variant B" })];
  const test1 = (status) => ({ data: { status, variants: { "Variant A": saved } }, error: null });
  const published = await load(rows, test1("published"));
  assert.deepEqual(published.links.map(({ outdated }) => outdated), [1, null, null, null, null, null, null]);
  assert.ok(published.links.every((row) => !("variant_snapshot" in row) && row.url.endsWith(row.token)));
  for (const table of ["web_share_links", "web_tests"]) assert.ok(published.asked.some(([from, key, value]) => from === table && key === "owner_id" && value === "t1"));
  // Nobody can open the links of an archived test; without the test the links are still listed.
  for (const row of [test1("archived"), { data: null, error: { message: "x" } }]) assert.deepEqual((await load(rows, row)).links.map(({ outdated }) => outdated), rows.map(() => null));
});

test("the links still load when a stored test is oddly typed", async () => {
  const row = { id: "l", token: "l", variant_name: "Variant A", variant_snapshot: odd, settings: { randomize: true }, is_active: true, created_at: "", class_id: null };
  const saved = edit((v) => { v.questions[0].question = "New?"; }, odd);
  assert.deepEqual((await load([row], { data: { status: "published", variants: { "Variant A": saved } }, error: null })).links.map(({ outdated }) => outdated), [1]);
});
