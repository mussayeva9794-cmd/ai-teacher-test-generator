import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { paragraphs, readZip } from "./docx-reader.mjs";

const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.ownMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = (token) => globalThis.ownMocks.client(token);"],
  ["@/lib/supabase-admin", "export const adminClient = () => { throw new Error('not needed'); };"],
  ["@/lib/groq", "export class GroqGenerationError extends Error {} export const groqErrorResponse = () => null; export const generateQuestion = async (input) => { globalThis.ownMocks.prompts.push(input); return { id: 'x', question: 'new', skill_tag: 'тема ИИ' }; };"],
  ["@/lib/generation-quota", "export const reserveGenerationWindow = async () => ({ status: 'allowed' }); export const releaseGenerationWindow = async () => {}; export const quotaErrorResponse = () => null;"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/lib/")) return nextResolve(new URL(`../lib/${specifier.slice(6)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});

const { POST } = await import("../app/api/tests/route.ts");
const { PATCH } = await import("../app/api/tests/[id]/route.ts");
const { POST: replaceQuestion } = await import("../app/api/tests/[id]/regenerate/route.ts");
const { answerReview, grade, personalizedVariant, studentVariant } = await import("../lib/assessment.ts");
const { MAX_PASTE_LENGTH, parsePastedQuestions } = await import("../lib/paste-questions.ts");
const { dictionaries } = await import("../lib/i18n/dictionaries/index.ts");
const { testLanguage } = await import("../lib/i18n/config.ts");
const { sourceTests } = await import("../lib/take-questions.ts");
const { wordFile } = await import("../lib/word-file.ts");

const text = "1. Столица Казахстана?\nA) Алматы\n*B) Астана\nC) Шымкент\n\n2. Чётные числа?\nA) 2\nB) 3\nC) 4\nОтвет: A, C";
const base = { kind: "own", language: "russian", title: " Повторение ", gradeLevel: "5 класс", text };

function setup({ role = "teacher", failure = null } = {}) {
  const inserts = [], patches = [];
  globalThis.ownMocks = {
    prompts: [],
    actor: role && { id: "teacher-1", role, accessToken: "token" },
    client: token => { assert.equal(token, "token", "the row is written with the teacher's own rights"); return { from: table => {
      assert.equal(table, "web_tests");
      return {
        insert: row => { inserts.push(row); return { select: () => ({ single: async () => ({ data: failure ? null : { id: "new-test" }, error: failure }) }) }; },
        select: () => ({ eq() { return this; }, maybeSingle: async () => ({ data: inserts[0], error: null }) }),
        update: patch => { patches.push(patch); return { eq() { return this; }, select() { return this; }, maybeSingle: async () => ({ data: { id: "new-test", status: "draft" }, error: null }) }; },
      };
    } }; },
  };
  return { inserts, patches };
}
const send = body => POST({ json: async () => body });
async function created(body = base) {
  const { inserts } = setup();
  assert.equal((await send(body)).status, 200);
  return inserts[0];
}

test("pasted questions become a one-variant draft in the shape the editor stores", async () => {
  const { inserts, patches } = setup();
  const response = await send(base);
  assert.deepEqual([response.status, await response.json()], [200, { id: "new-test" }]);
  const common = { explanation: "", skill_tag: "" };
  assert.deepEqual(inserts, [{
    owner_id: "teacher-1", title: "Повторение", topic: "", language: "russian", grade_level: "5 класс", status: "draft",
    variants: { "Variant A": { title: "Повторение", instructions: "", questions: [
      { ...common, id: "manual-1", type: "multiple_choice", question: "Столица Казахстана?", options: ["Алматы", "Астана", "Шымкент"], correct_answer: "Астана" },
      { ...common, id: "manual-2", type: "multiple_select", question: "Чётные числа?", options: ["2", "3", "4"], correct_answer: "", correct_answers: ["2", "4"] },
    ] } },
  }]);
  // The editor saves and publishes it as it is.
  const saved = await PATCH({ json: async () => ({ variants: inserts[0].variants, status: "published" }) }, { params: Promise.resolve({ id: "new-test" }) });
  assert.equal(saved.status, 200);
  assert.equal(patches[0].status, "published");
});

test("students take the test without its key and it is graded like a generated one", async () => {
  const variant = (await created()).variants["Variant A"];
  const taken = personalizedVariant(variant, "token", "student-1", true);
  assert.deepEqual(taken.questions.map(({ id }) => id).sort(), ["manual-1", "manual-2"]);
  for (const question of studentVariant(taken).questions) assert.ok(question.options.length === 3 && !("correct_answer" in question) && !("correct_answers" in question));
  const right = { "manual-1": "Астана", "manual-2": ["4", "2"] };
  const full = grade(taken, right), half = grade(taken, { ...right, "manual-1": "Алматы" });
  assert.deepEqual([full.percentage, full.requires_manual_review, full.total_questions], [100, false, 2]);
  assert.equal(half.percentage, 50);
  assert.deepEqual(answerReview(variant, right, full).map(({ score, correct }) => [score, correct.includes("Астана") || correct.includes("4")]), [[1, true], [1, true]]);
});

test("the Word file and the list of tests to take questions from include it", async () => {
  const row = await created();
  const file = wordFile(row.title, [{ name: "Variant A", variant: row.variants["Variant A"], answers: null }], "ru");
  const printed = paragraphs(readZip(await file.arrayBuffer())["word/document.xml"]).join("\n");
  for (const part of ["Столица Казахстана?", "Шымкент", "Чётные числа?"]) assert.ok(printed.includes(part), part);
  // A test may be called like a written work; only the real written works are left out.
  const titles = ["Диктант", "Эссе", "Essay", "Dictation", "Списывание", "Сөздік диктант"];
  const own = await Promise.all(titles.map(async title => ({ ...await created({ ...base, title }), id: title })));
  const dictation = { ...await created({ kind: "dictation", language: "russian", title: "Осень", text: "Кот спит." }), id: "dictation" };
  assert.deepEqual(sourceTests([...own, dictation], { id: "other", language: "russian" }).map(({ id }) => id).sort(), titles.sort());
});

test("a question replaced by AI is about the title when there is no topic", async () => {
  const { inserts } = setup();
  await send(base);
  const replace = () => replaceQuestion({ json: async () => ({ variant_name: "Variant A", question_id: "manual-1" }) }, { params: Promise.resolve({ id: "new-test" }) });
  assert.equal((await replace()).status, 200);
  inserts[0].topic = "Дроби";
  assert.equal((await replace()).status, 200);
  assert.deepEqual(globalThis.ownMocks.prompts.map(({ topic }) => topic), ["Повторение", "Дроби"]);
});

test("a replaced question keeps the topic that is in the editor, saved or not", async () => {
  const { inserts } = setup();
  await send(base);
  const stored = inserts[0].variants["Variant A"].questions[0];
  const replace = async (sent, saved) => {
    stored.skill_tag = saved;
    globalThis.ownMocks.prompts = [];
    const response = await replaceQuestion({ json: async () => ({ variant_name: "Variant A", question_id: "manual-1", ...sent }) }, { params: Promise.resolve({ id: "new-test" }) });
    assert.equal(response.status, 200);
    return [globalThis.ownMocks.prompts[0].objective, (await response.json()).question.skill_tag];
  };
  const twice = topic => [topic, topic];
  assert.deepEqual(await replace({ skill_tag: " Дроби " }, ""), twice("Дроби"));
  assert.deepEqual(await replace({ skill_tag: "Дроби" }, "Проценты"), twice("Дроби"));
  // Cleared in the editor: AI names the topic itself.
  assert.deepEqual(await replace({ skill_tag: "" }, "Проценты"), ["", "тема ИИ"]);
  assert.deepEqual(await replace({ skill_tag: "  " }, "Проценты"), ["", "тема ИИ"]);
  // Nothing usable sent: the stored one.
  for (const sent of [{}, { skill_tag: null }, { skill_tag: { a: 1 } }]) assert.deepEqual(await replace(sent, "Проценты"), twice("Проценты"));
  assert.deepEqual(await replace({ skill_tag: "я".repeat(500) }, ""), twice("я".repeat(120)));
  assert.deepEqual(await replace({ skill_tag: "я".repeat(200) }, "я".repeat(200)), twice("я".repeat(200)));
});

test("long gaps in a pasted line are read quickly and change nothing", () => {
  const gap = " ".repeat(99_000);
  for (const [text, questions, problem] of [
    [`1. q?\nA) 1\nB) 2\nОтвет: A${gap}B`, 0, "answer_unclear"], [`1)${gap}a\u2029b`, 0, "few_options"], [`1. q\nA)${gap}a\u2029b`, 0, "few_options"],
    [`1. q\nA) 3${gap}C) 5\nB) 4\nОтвет: B`, 0, "layout"], [`1.${gap}q${gap}w\n*A)${gap}3\nB) 4${gap}`, 1, undefined],
  ]) {
    const start = performance.now(), read = parsePastedQuestions(text, 50);
    assert.ok(performance.now() - start < 2000, "too slow");
    assert.deepEqual([read.questions.length, read.skipped[0]?.problem], [questions, problem]);
  }
  assert.equal(parsePastedQuestions(`1. q${gap}w\n*A) 3\nB) 4`, 50).questions[0].question, "q w");
});

test("the server reads the text itself and refuses what it cannot use", async () => {
  const { inserts } = setup();
  for (const [change, why] of [
    [{ kind: "poem" }], [{ language: "german" }], [{ title: "  " }], [{ title: 5 }], [{ text: "" }], [{ text: ["1. q"] }], [{ text: undefined, questions: [{ id: "x" }] }],
    [{ text: "Просто текст" }, "no questions"], [{ text: "1. q\nA) 1\nB) 2" }, "no key"], [{ text: "1. q\nA) 1\nB) 2\nОтвет: C" }, "a key outside the options"],
    [{ text: "1. q\n*A) 1\n*B) 2\n*C) 3" }, "every option is right"], [{ text: `${text}\n${" ".repeat(MAX_PASTE_LENGTH)}x` }, "too long"],
  ]) assert.equal((await send({ ...base, ...change })).status, 400, why ?? JSON.stringify(change));
  assert.equal(inserts.length, 0);
  for (const role of ["student", null]) { setup({ role }); assert.equal((await send(base)).status, 401); }
  setup({ failure: { code: "x" } });
  const log = console.error;
  console.error = () => {};
  try { assert.equal((await send(base)).status, 503); } finally { console.error = log; }
});

test("at most 50 questions are taken and long titles and grades are cut", async () => {
  const many = Array.from({ length: 60 }, (_, i) => `${i + 1}. Вопрос ${i + 1}?\n*A) да\nB) нет`).join("\n\n");
  const row = await created({ ...base, title: "т".repeat(300), gradeLevel: "5".repeat(300), text: `Контрольная работа\n\n${many}` });
  const { questions } = row.variants["Variant A"];
  assert.deepEqual([questions.length, new Set(questions.map(({ id }) => id)).size, questions[49].question], [50, 50, "Вопрос 50?"]);
  const { skipped, extra } = parsePastedQuestions(`Контрольная работа\n\n${many}`, 50);
  assert.deepEqual([skipped.length, extra], [11, 10], "the ten questions over the limit are told apart from the heading");
  assert.deepEqual([row.title.length, row.grade_level.length], [180, 80]);
});

test("a new test starts in the language of the interface", () => {
  assert.deepEqual(["ru", "kk", "en"].map(testLanguage), ["russian", "kazakh", "english"]);
});

test("the Russian question before creating a test agrees with its numbers", () => {
  const { confirmSkipped } = dictionaries.ru.own;
  for (const [n, fragments, fit] of [[1, "1 фрагмент", "1 не поместится"], [2, "2 фрагмента", "2 не поместятся"], [5, "5 фрагментов", "5 не поместятся"], [21, "21 фрагмент", "21 не поместится"]]) {
    assert.equal(confirmSkipped(n, n), `Не распознано: ${fragments}. В тест войдут только первые 50 вопросов, ещё ${fit}. Создать тест?`);
  }
});
