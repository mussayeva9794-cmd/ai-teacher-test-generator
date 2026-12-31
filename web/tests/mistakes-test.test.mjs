import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { analyzeVariant } from "../lib/analytics.ts";
import { grade, isValidVariant, personalizedVariant } from "../lib/assessment.ts";
import { boardItems, questionVersions } from "../lib/board-review.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { copyPrefix, questionDifficulty } from "../lib/question-difficulty.ts";
import { mistakeCounts, mistakeQuestions, mistakesTest, readQuestionRefs } from "../lib/mistakes-test.ts";

const base = { explanation: "Why", skill_tag: "s", correct_answer: "" };
const choice = (id, question, extra = {}) => ({ ...base, id, type: "multiple_choice", question, options: ["yes", "no"], correct_answer: "yes", ...extra });
const problem = { ...base, id: "p", type: "problem", question: "v = {v}. Twice?", formula: "v*2", variables: [{ name: "v", min: 2, max: 9 }] };
const dictation = { ...base, id: "d", type: "dictation", dictation_mode: "dictation", question: "Write", correct_answer: "The cat sleeps." };
const variant = (questions, extra = {}) => ({ title: "T", instructions: "Ten questions", questions, ...extra });

// Works graded by the real code: `works` holds the answers given in each variant.
const attemptsOf = (variants, works) => Object.entries(works).flatMap(([name, list]) => list.map((answers, i) => {
  const result = grade(personalizedVariant(variants[name], "tok", `${name}${i}`, true), answers);
  return { id: `${name}${i}`, student_name: "S", variant_name: name, answers, result, percentage: result.percentage, versions: questionVersions(variants[name].questions) };
}));
const refs = (variants, works, today = variants) => mistakeQuestions(today, attemptsOf(variants, works)).map(ref => `${ref.variant}:${ref.id}`);

test("the mistakes of every variant come together, hardest first, solved ones stay out", () => {
  const variants = {
    A: variant([choice("q1", "a1"), choice("q2", "a2"), choice("q3", "a3")]),
    B: variant([choice("q1", "b1"), choice("q2", "b2")]),
    C: variant([choice("q1", "nobody took it")]),
  };
  assert.deepEqual(refs(variants, {
    A: [{ q1: "yes", q2: "no", q3: "yes" }, { q1: "yes", q2: "yes", q3: "yes" }, { q1: "no", q2: "no", q3: "yes" }],
    B: [{ q1: "no", q2: "yes" }],
  }), ["B:q1", "A:q2", "A:q1"]);
  assert.deepEqual(refs(variants, {}), []);
  assert.deepEqual(refs(variants, { A: [{ q1: "yes", q2: "yes", q3: "yes" }] }), []);
});

test("within one variant it is exactly what the board review shows", () => {
  const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
  const variants = { A: variant([choice("q1", "1"), open, problem, dictation, choice("q2", "2")]) };
  const attempts = attemptsOf(variants, { A: [{ q1: "yes", o: "city", p: "1", d: "The cat sleep.", q2: "no" }, { q1: "yes", o: "Astana", p: "1", q2: "yes" }] });
  const { questions } = variants.A;
  const board = boardItems(analyzeVariant("A", attempts, questions), questions, attempts).map(item => item.question.id);
  assert.equal(board.length, 4);
  assert.deepEqual(mistakeQuestions(variants, attempts).map(ref => ref.id), board);
});

test("a task found in several variants goes in once, a similar one stays", () => {
  const variants = {
    A: variant([choice("q1", "Same  task "), choice("q2", "Pick the right spelling", { options: ["Oral", "Aral"], correct_answer: "Aral" })]),
    B: variant([choice("x", "Same task", { options: ["no", "yes"] }), choice("y", "Pick the right spelling", { options: ["Orel", "Oral"], correct_answer: "Oral" })]),
  };
  // Of the two copies the one the class did worse on gives its place.
  assert.deepEqual(refs(variants, { A: [{ q1: "yes", q2: "Oral" }, { q1: "no", q2: "Oral" }], B: [{ x: "no", y: "Orel" }] }), ["A:q2", "B:x", "B:y"]);
});

test("questions deleted after the test are left out, written works have nothing to offer", () => {
  const variants = { A: variant([choice("q1", "1"), choice("q2", "2")]) };
  assert.deepEqual(refs(variants, { A: [{}] }, { A: variant([variants.A.questions[1]]) }), ["A:q2"]);
  assert.deepEqual(refs({ A: variant([dictation]) }, { A: [{ d: "A dog." }] }), []);
});

test("the new test has one valid variant with fresh ids and nothing of the old points", () => {
  const assessment = { kind: "sor", rows: [{ task: 1, criterion: "c", descriptor: "d", points: 5 }, { task: 2, criterion: "c", descriptor: "d", points: 1 }] };
  const material = { sources: [{ label: "Textbook" }], source_text: "Text" };
  const variants = { "Variant A": variant([choice("q1", "a1"), problem], { assessment, ...material }), "Variant B": variant([choice("q1", "b1")]) };
  const before = structuredClone(variants);
  const made = mistakesTest({ title: "Fractions", language: "english", variants }, [{ variant: "Variant A", id: "p" }, { variant: "Variant B", id: "q1" }, { variant: "Variant A", id: "q1" }]);
  assert.deepEqual(Object.keys(made.variants), ["Variant A"]);
  const only = made.variants["Variant A"];
  assert.ok(isValidVariant(only));
  assert.deepEqual(only.questions, [{ ...problem, id: "easy-m1" }, choice("medium-m2", "b1"), choice("easy-m3", "a1")]);
  assert.deepEqual({ ...only, questions: [] }, { title: made.title, instructions: "", questions: [], ...material });
  assert.deepEqual(variants, before);
});

test("the title follows the language of the test and fits the limit", () => {
  const title = (language, name = "X") => mistakesTest({ title: name, language, variants: { A: variant([choice("q", "1")]) } }, [{ variant: "A", id: "q" }]).title;
  assert.deepEqual(["russian", "kazakh", "english"].map(language => title(language)), ["Работа над ошибками: X", "Қатемен жұмыс: X", "Work on mistakes: X"]);
  assert.equal(title("russian", " "), "Работа над ошибками");
  for (const language of ["russian", "kazakh", "english"]) assert.equal(title(language, title(language)), title(language), "a second round does not repeat the words");
  assert.equal(title("russian", "x".repeat(180)).length, 180);
});

test("a question that is gone gives no test at all rather than a shorter one", () => {
  const source = { title: "X", language: "russian", variants: { A: variant([choice("q", "1")]) } };
  for (const missing of [{ variant: "A", id: "gone" }, { variant: "B", id: "q" }, { variant: "__proto__", id: "q" }])
    assert.equal(mistakesTest(source, [{ variant: "A", id: "q" }, missing]), null);
  assert.equal(mistakesTest(source, [{ variant: "__proto__", id: "q" }]), null);
});

test("only a list of 1 to 50 questions is accepted", () => {
  const ref = { variant: "A", id: "q" };
  const many = count => Array.from({ length: count }, (_, i) => ({ variant: "A", id: `q${i}` }));
  assert.equal(readQuestionRefs(many(50)).length, 50);
  assert.equal(readQuestionRefs([ref, { variant: "B", id: "q" }]).length, 2);
  assert.equal(readQuestionRefs([ref, { ...ref }]), null);
  for (const bad of [undefined, null, "A", {}, [], many(51), [null], ["A"], [{ variant: "A" }], [{ variant: "A", id: 1 }]]) assert.equal(readQuestionRefs(bad), null);
});

test("confirmed mistakes come before the unconfirmed, so a chosen number takes them first", () => {
  const short = id => ({ ...base, id, type: "short_answer", question: id, correct_answer: "Astana" });
  const old = { A: variant([short("waiting"), choice("edited", "old wording"), short("partly"), choice("rare", "1"), choice("hard", "2")]) };
  const today = { A: variant(old.A.questions.map(question => question.id === "edited" ? { ...question, question: "new wording" } : question)) };
  const works = [
    // Every "waiting" answer is still for the teacher; of "partly" one is empty, a mistake for certain.
    { waiting: "city", edited: "no", partly: "city", rare: "no", hard: "no" },
    { waiting: "town", edited: "no", partly: "", rare: "yes", hard: "no" },
    { waiting: "Astana", edited: "no", partly: "Astana", rare: "yes", hard: "no" },
  ];
  const order = refs(old, { A: works }, today);
  assert.deepEqual(order, ["A:hard", "A:partly", "A:rare", "A:waiting", "A:edited"]);
});

test("one answer waiting for the teacher does not push the hardest question behind the easy ones", () => {
  const open = { ...base, id: "open", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
  const works = Array.from({ length: 20 }, (_, i) => ({ open: i ? "" : "city", rare: i ? "yes" : "no", half: i % 2 ? "yes" : "no" }));
  assert.deepEqual(refs({ A: variant([choice("rare", "1"), choice("half", "2"), open]) }, { A: works }), ["A:open", "A:half", "A:rare"]);
});

test("a replaced or copied question of the new test keeps the difficulty it had in the original", () => {
  const list = [choice("q-1", "1")];
  const four = { "Variant A": variant(list), "Variant B": variant(list), "Variant C": variant(list), "Variant D": variant(["mixed-1", "mixed-3", "hard-r1a2b", "manual-1"].map(id => choice(id, id))) };
  const from = [["Variant A", "q-1", "easy"], ["Variant B", "q-1", "medium"], ["Variant C", "q-1", "hard"], ["Variant D", "mixed-1", "easy"], ["Variant D", "mixed-3", "hard"], ["Variant D", "hard-r1a2b", "hard"], ["Variant D", "manual-1", "medium"]];
  const expected = from.map(item => item[2]);
  const difficulties = variants => variants["Variant A"].questions.map(({ id }) => questionDifficulty(variants, "Variant A", id));
  assert.deepEqual(from.map(([name, id]) => questionDifficulty(four, name, id)), expected);
  const first = mistakesTest({ title: "X", language: "russian", variants: four }, from.map(([name, id]) => ({ variant: name, id }))).variants;
  assert.deepEqual(difficulties(first), expected);
  // Mistakes of a mistakes test, in another order.
  const second = mistakesTest({ title: "X", language: "russian", variants: first }, first["Variant A"].questions.map(({ id }) => ({ variant: "Variant A", id })).reverse()).variants;
  assert.deepEqual(difficulties(second), [...expected].reverse());
  // The ids of a replacement and of a teacher's copy; a question the teacher added has no known difficulty.
  assert.equal(questionDifficulty(first, "Variant A", "hard-r9f8e"), "hard");
  assert.equal(copyPrefix(first, "hard-m3"), "hard");
  assert.equal(questionDifficulty(first, "Variant A", "manual-1"), "medium");
  // In an ordinary test nothing changes: the variant decides, whatever the id says.
  assert.deepEqual(["Variant A", "Variant B", "Variant C"].map(name => questionDifficulty(four, name, "hard-1")), ["easy", "medium", "hard"]);
  assert.deepEqual([copyPrefix(four, "hard-1"), copyPrefix(first, "manual-1")], ["manual", "manual"]);
});

test("the numbers offered are smaller than the total, and a short test offers none", () => {
  assert.deepEqual([0, 1, 5, 6, 10, 11, 20, 21, 63].map(mistakeCounts),
    [[], [], [], [5], [5], [5, 10], [5, 10, 15], [5, 10, 15, 20], [5, 10, 15, 20]]);
});

test("the texts beside the button count correctly in every language", () => {
  const { mistakesTotal } = dictionaries.ru.testPage;
  assert.deepEqual([1, 3, 5].map(mistakesTotal), ["В тест войдёт 1 вопрос.", "В тест войдут 3 вопроса.", "В тест войдут 5 вопросов."]);
  assert.match(dictionaries.en.testPage.mistakesTotal(1), / 1 question\.$/);
  for (const locale of ["ru", "kk", "en"]) {
    const p = dictionaries[locale].testPage;
    assert.match(p.mistakesAll(23, 23), /^\D+\(23\)$/);
    assert.match(p.mistakesAll(50, 63), /50.*63|63.*50/);
    assert.notEqual(p.mistakesLead(true), p.mistakesLead(false));
  }
});

// POST /api/tests/[id]/mistakes
const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.mistakeMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = () => globalThis.mistakeMocks.db;"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { POST } = await import("../app/api/tests/[id]/mistakes/route.ts");
const source = { title: "Дроби", topic: "Math", language: "russian", grade_level: "5", variants: { "Variant A": variant([choice("q1", "1"), choice("q2", "2")]) } };

function setup({ found = source, loadError = null, insertError = null } = {}) {
  const inserted = [], filters = [];
  const q = { select: () => q, eq: (c, v) => { filters.push([c, v]); return q; }, maybeSingle: async () => ({ data: found, error: loadError }), single: async () => insertError ? { data: null, error: insertError } : { data: { id: "new" }, error: null } };
  globalThis.mistakeMocks = { actor: { id: "t1", role: "teacher", accessToken: "x" }, db: { from: () => ({ ...q, insert: row => { inserted.push(row); return q; } }) } };
  return { inserted, filters };
}
const call = (body = JSON.stringify({ questions: [{ variant: "Variant A", id: "q2" }] })) =>
  POST(new Request("http://x", { method: "POST", body }), { params: Promise.resolve({ id: "old" }) });

test("one request creates one private draft with only the chosen questions of the teacher's own test", async () => {
  const { inserted, filters } = setup();
  assert.deepEqual(await (await call()).json(), { id: "new" });
  assert.deepEqual(filters, [["id", "old"], ["owner_id", "t1"]]);
  assert.equal(inserted.length, 1);
  const { variants, ...row } = inserted[0];
  assert.deepEqual(row, { owner_id: "t1", title: "Работа над ошибками: Дроби", topic: "Math", language: "russian", grade_level: "5", status: "draft" });
  assert.deepEqual(variants["Variant A"].questions.map(question => question.question), ["2"]);
});

test("nothing is created for others, for a bad request or for a changed test", async () => {
  const refused = async (status, setting, body, actor) => {
    const { inserted } = setup(setting);
    if (actor !== undefined) globalThis.mistakeMocks.actor = actor;
    assert.equal((await call(body)).status, status);
    assert.deepEqual(inserted, []);
  };
  await refused(401, {}, undefined, null);
  await refused(401, {}, undefined, { id: "s1", role: "student" });
  await refused(404, { found: null });
  await refused(503, { found: null, loadError: { code: "x" } });
  const many = JSON.stringify({ questions: Array.from({ length: 51 }, (_, i) => ({ variant: "Variant A", id: `q${i}` })) });
  for (const body of ["", "null", "[]", "{}", '{"questions":[]}', many]) await refused(400, {}, body);
  await refused(409, {}, JSON.stringify({ questions: [{ variant: "Variant A", id: "q1" }, { variant: "Variant A", id: "gone" }] }));
});

test("a failed insert is reported", async () => {
  setup({ insertError: { code: "x" } });
  const log = console.error; console.error = () => {};
  try { assert.equal((await call()).status, 503); } finally { console.error = log; }
});
