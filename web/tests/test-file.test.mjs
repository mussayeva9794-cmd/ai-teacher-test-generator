import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// A test handed to a colleague as a file: lib/test-file.ts and POST /api/tests/import.
const modules = new Map([
  ["@/lib/auth", "export const actorFromRequest = async () => globalThis.fileMocks.actor; export const jsonError = (message, status = 400) => Response.json({ error: message }, { status });"],
  ["@/lib/supabase", "export const userClient = token => { globalThis.fileMocks.tokens.push(token); return globalThis.fileMocks.db; };"],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (modules.has(specifier)) return { url: `data:text/javascript,${encodeURIComponent(modules.get(specifier))}`, shortCircuit: true };
    if (specifier.startsWith("@/")) return nextResolve(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    return nextResolve(specifier, context);
  },
});
const { hasPrivateMaterial, MAX_TEST_FILE_BYTES, readTestFile, TEST_FILE_ERRORS, testFileName, writeTestFile } = await import("../lib/test-file.ts");
const { POST } = await import("../app/api/tests/import/route.ts");
const { DEFAULT_NORMS } = await import("../lib/dictation.ts");
const { WRITTEN_KINDS, writtenVariant } = await import("../lib/written-work.ts");
const { isWrittenType, QUESTION_TYPES, WRITTEN_TYPES } = await import("../lib/question-validation.ts");
const { dictionaries } = await import("../lib/i18n/dictionaries/index.ts");

const base = { explanation: "Потому что $a<b$", skill_tag: "тема", correct_answer: "" };
const QUESTIONS = [
  { ...base, id: "easy-1", type: "multiple_choice", question: "Сколько будет $\\frac{1}{2}+\\frac{1}{2}$?\nВторая строка", options: ["1", "<b>2</b>", "\"3\""], correct_answer: "1", source_reference: "с. 12", bloom_level: "application" },
  { ...base, id: "easy-2", type: "multiple_select", question: "Чётные?", options: ["2", "3", "4"], correct_answers: ["2", "4"] },
  { ...base, id: "easy-3", type: "true_false", question: "Жер айналады", options: ["Дұрыс", "Бұрыс"], correct_answer: "Дұрыс" },
  { ...base, id: "easy-4", type: "short_answer", question: "Сколько? 😀", correct_answer: "0,5" },
  { ...base, id: "easy-5", type: "matching", question: "Соедините", pairs: [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }] },
  { ...base, id: "easy-6", type: "ordering", question: "По порядку", items: ["бір", "екі", "үш"] },
  { ...base, id: "easy-7", type: "problem", question: "v = {v}, t = {t}. s?", variables: [{ name: "v", min: -2.5, max: 90, step: 0.5 }, { name: "t", min: 1, max: 9 }], formula: "v*t", unit: "м", tolerance: 0, answer_kind: "number" },
  { ...base, id: "easy-8", type: "problem", question: "Раскройте {a}(x+1)", variables: [{ name: "a", min: 2, max: 5 }], formula: "a*x+a", answer_kind: "expression" },
  { ...base, id: "easy-9", type: "dictation", question: "Напишите диктант", correct_answer: "Наступила осень.\nЛистья — жёлтые.", dictation_mode: "dictation", grade_norms: DEFAULT_NORMS.dictation },
  { ...base, id: "easy-10", type: "essay", question: "Напишите эссе", criteria: [{ name: "Раскрытие темы", points: 5 }, { name: "Грамотность", points: 3 }], min_words: 0 },
];
const variant = (letter, questions = QUESTIONS) => ({
  title: `Дроби ${letter}`, instructions: "Отвечайте сами.", questions: questions.map(question => ({ ...question, id: `${question.id}${letter}` })),
  sources: [{ label: "Учебник", pages: "12–14", url: "https://example.kz/book" }, { label: "Конспект" }], source_text: "Материал урока",
  assessment: { kind: "sor", rows: [{ task: 1, criterion: "Складывает дроби", descriptor: "Находит сумму", points: 2 }] },
});
const TEST = {
  title: "Дроби, 5 класс", topic: "Математика", language: "kazakh", grade_level: "5 класс",
  variants: { "Variant A": variant("A"), "Variant B": variant("B"), "Variant C": variant("C"), "Variant D": variant("D", QUESTIONS.slice(0, 3)) },
};
const one = (...questions) => ({ ...TEST, variants: { "Variant A": { title: "x", instructions: "", questions } } });
const file = (content, head = {}) => JSON.stringify({ format: "mugalim-test", version: 1, test: content, ...head });
const problem = source => readTestFile(source).problem;

test("every question type, all variants, the table and the sources come back unchanged", () => {
  assert.deepEqual(new Set(QUESTIONS.map(question => question.type)), new Set([...QUESTION_TYPES, ...WRITTEN_TYPES]));
  const text = writeTestFile(TEST);
  assert.deepEqual(readTestFile(text), { test: TEST });
  assert.equal(writeTestFile(readTestFile(text).test), text);
  for (const question of QUESTIONS) assert.deepEqual(readTestFile(writeTestFile(one(question))).test.variants["Variant A"].questions, [question], question.type);
  for (const kind of WRITTEN_KINDS) {
    const work = { ...TEST, variants: { "Variant A": writtenVariant(kind, "russian", "Работа", "Текст работы") } };
    assert.ok(work.variants["Variant A"].questions.every(question => isWrittenType(question.type)));
    assert.deepEqual(readTestFile(writeTestFile(work)), { test: work }, kind);
  }
});

test("the largest allowed tests still fit", () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ ...QUESTIONS[0], id: `q${i}`, question: "Ж".repeat(1500) }));
  const big = { ...TEST, variants: Object.fromEntries(["A", "B", "C", "D"].map(letter => [`Variant ${letter}`, { ...variant(letter, many), source_text: "ғ".repeat(12000) }])) };
  assert.deepEqual(readTestFile(writeTestFile(big)), { test: big });
});

test("the file says nothing about its author, students, links or results", () => {
  const private_ = { id: "test-id", owner_id: "owner-id", status: "published", created_at: "2026", updated_at: "2026", links: ["tok"], submitted: 3, to_check: 1, email: "a@b.kz" };
  const row = { ...TEST, ...private_, variants: { "Variant A": { ...variant("A"), note: "secret-note", questions: [{ ...QUESTIONS[0], author: "secret-author", pairs: null }] } } };
  const content = JSON.parse(writeTestFile(row));
  assert.deepEqual(Object.keys(content).sort(), ["format", "test", "version"]);
  assert.deepEqual(Object.keys(content.test).sort(), ["grade_level", "language", "title", "topic", "variants"]);
  assert.deepEqual(content.test.variants["Variant A"].questions, [QUESTIONS[0]]);
  assert.doesNotMatch(JSON.stringify(content), /secret|owner-id|test-id|a@b\.kz|tok/);
});

test("older tests without the optional texts open with empty ones", () => {
  const { explanation, skill_tag, ...bare } = QUESTIONS[3];
  const read = readTestFile(writeTestFile({ title: "x", topic: null, language: "russian", variants: { "Variant A": { title: "x", questions: [{ ...bare, options: null }] } } }));
  assert.deepEqual(read.test, { title: "x", topic: "", grade_level: "", language: "russian", variants: { "Variant A": { title: "x", instructions: "", questions: [{ ...bare, explanation: "", skill_tag: "" }] } } });
});

test("a test that could not be opened again is not given out", () => {
  assert.equal(writeTestFile(one({ ...QUESTIONS[0], correct_answer: "нет такого" })), null);
  assert.equal(writeTestFile({ ...TEST, variants: {} }), null);
});

test("an old test without a title takes its topic or the title of a variant", () => {
  const name = (title, topic) => [readTestFile(writeTestFile({ ...TEST, title, topic })).test.title, testFileName({ ...TEST, title, topic }, "n")];
  assert.deepEqual(name(" ", "Математика"), ["Математика", "Математика (n).json"]);
  assert.deepEqual(name("", null), ["Дроби A", "Дроби A (n).json"]);
  assert.deepEqual(name("Своё", "Математика"), ["Своё", "Своё (n).json"]);
});

test("a long title is cut without breaking a character", () => {
  const cut = title => readTestFile(writeTestFile({ ...TEST, title })).test.title;
  assert.equal(cut(`${"ж".repeat(179)}😀 конец`), "ж".repeat(179));
  assert.equal(cut(`${"ж".repeat(178)}😀 конец`), `${"ж".repeat(178)}😀`);
  assert.equal(readTestFile(file({ ...TEST, title: `${"ж".repeat(179)}😀` })).test.title, "ж".repeat(179));
});

test("the teacher is told about source material and essay notes only when the file has them", () => {
  const essay = QUESTIONS.at(-1);
  assert.equal(hasPrivateMaterial(one(...QUESTIONS)), false);
  assert.equal(hasPrivateMaterial(one({ ...essay, correct_answer: " " })), false);
  assert.equal(hasPrivateMaterial(one({ ...essay, correct_answer: "Заметка" })), true);
  const last = extra => ({ ...TEST, variants: { "Variant A": one(QUESTIONS[0]).variants["Variant A"], "Variant D": { ...one(QUESTIONS[0]).variants["Variant A"], ...extra } } });
  assert.deepEqual([{}, { sources: [] }, { source_text: "" }, { source_text: "Текст" }, { sources: [{ label: "план.pdf" }] }].map(extra => hasPrivateMaterial(last(extra))), [false, false, false, true, true]);
  for (const [locale, sentence] of Object.entries({
    ru: "В файл также попадут исходный материал (текст, название, ссылка) и ваши заметки к эссе.",
    kk: "Файлға бастапқы материал (мәтіні, атауы, сілтемесі) және эссеге арналған жазбаларыңыз да кіреді.",
    en: "The file also includes your source material (text, name, link) and your essay notes.",
  })) {
    const { confirm } = dictionaries[locale].testFile;
    assert.equal(confirm(true, false), `${confirm(false, false)} ${sentence}`);
    assert.ok(confirm(true, true).startsWith(`${confirm(true, false)} `) && !confirm(false, true).includes(sentence));
  }
});

test("wrong, empty, cut, newer and huge files are told apart", () => {
  const text = writeTestFile(TEST);
  for (const other of ["Привет", "%PDF-1.7", "{}", "[]", "null", "1", "\"mugalim\"", JSON.stringify(TEST), file(TEST, { format: "other" })]) assert.equal(problem(other), "foreign", other.slice(0, 20));
  for (const broken of ["", "  \n", text.slice(0, -20), file(null), file([]), file("x"), file({})]) assert.equal(problem(broken), "damaged", broken.slice(0, 40));
  for (const version of [0, 2, "1", null, undefined]) assert.equal(problem(file(TEST, { version })), "version");
  assert.equal(problem("я".repeat(MAX_TEST_FILE_BYTES / 2 + 1)), "size");
  assert.equal(problem("[".repeat(MAX_TEST_FILE_BYTES)), "foreign");
});

test("every field of the wrong kind or size is refused", () => {
  const q = QUESTIONS[0];
  const variants = content => ({ ...TEST, variants: content });
  const wrong = [
    { ...TEST, title: 5 }, { ...TEST, title: "" }, { ...TEST, title: undefined }, { ...TEST, topic: {} }, { ...TEST, topic: "x".repeat(181) },
    { ...TEST, language: "french" }, { ...TEST, language: undefined }, { ...TEST, grade_level: ["5"] }, { ...TEST, grade_level: "x".repeat(81) },
    variants(null), variants([]), variants([variant("A")]), variants({ "Variant B": variant("B") }), variants({ "Variant A": variant("A"), "Variant B": variant("B") }), variants({ "Variant A": [] }),
    variants({ "Variant A": { ...variant("A"), instructions: { html: "x" } } }), variants({ "Variant A": { ...variant("A"), source_text: "x".repeat(12001) } }),
    variants({ "Variant A": { ...variant("A"), sources: [{ label: "x", url: "javascript:alert(1)" }] } }),
    variants({ "Variant A": { ...variant("A"), assessment: { kind: "sor", rows: [{ task: 1, criterion: {}, descriptor: "", points: 1 }] } } }),
    one(), one(...Array.from({ length: 51 }, (_, i) => ({ ...q, id: `q${i}` }))), one(q, q), one(null), one([q]),
    one({ ...q, type: "__proto__" }), one({ ...q, id: "__proto__" }), one({ ...q, id: "constructor" }), one({ ...q, id: 7 }), one({ ...q, id: "x".repeat(201) }),
    one({ ...q, question: "x".repeat(100_001) }), one({ ...q, question: "a\0b" }), one({ ...q, question: "\ud800" }), one({ ...q, options: "1" }), one({ ...q, options: ["1", { toString: 1 }] }),
    one({ ...q, options: ["1", ...Array.from({ length: 50 }, (_, i) => `x${i}`)] }), one({ ...q, explanation: { a: 1 } }), one({ ...q, skill_tag: ["x"] }), one({ ...q, unit: 5 }), one({ ...q, tolerance: "1" }),
    one({ ...q, variables: "x" }), one({ ...q, variables: [{ name: {}, min: 1, max: 2 }] }), one({ ...q, answer_kind: "x" }), one({ ...q, dictation_mode: "x" }), one({ ...q, grade_norms: [] }), one({ ...q, items: [1] }), one({ ...q, pairs: [{ left: 1, right: 2 }] }),
    one({ ...QUESTIONS[6], formula: "window" }), one({ ...QUESTIONS[9], criteria: [] }),
  ];
  wrong.forEach((content, i) => assert.equal(problem(file(content)), "damaged", `case ${i}`));
});

test("unknown and prototype keys are dropped, not merged", () => {
  const source = file(one(QUESTIONS[0])).replace('"test":{', '"test":{"__proto__":{"owner_id":"evil"},"owner_id":"evil","constructor":1,').replace('"type":', '"__proto__":{"html":"<img>"},"html":"<img>","type":');
  const { test: read } = readTestFile(source);
  assert.deepEqual(read, one(QUESTIONS[0]));
  assert.equal(read.owner_id, undefined);
  assert.equal(Object.getPrototypeOf(read.variants["Variant A"].questions[0]), Object.prototype);
  assert.equal({}.owner_id, undefined);
});

test("file names are safe and say that the answers are inside", () => {
  const note = dictionaries.ru.testFile.fileNote;
  assert.equal(testFileName({ ...TEST, title: "Дроби: 5/6 класс." }, note), "Дроби 5 6 класс (для учителя, с ответами).json");
  assert.equal(testFileName({ ...TEST, title: "..." }, note), "test (для учителя, с ответами).json");
  assert.ok(testFileName({ ...TEST, title: "Ж".repeat(180) }, note).length < 140);
});

test("each reason is explained in every language, and the teacher is warned about the answers", () => {
  for (const [locale, t] of Object.entries(dictionaries)) {
    for (const message of Object.values(TEST_FILE_ERRORS)) assert.ok(t.serverErrors[message]?.length > 30, `${locale}: ${message}`);
    for (const text of [t.testFile.confirm(false, false), t.testFile.done]) assert.match(text, { ru: /правильные ответы.*не ученикам/, kk: /дұрыс жауаптар.*оқушыларға емес/, en: /correct answers.*not to students/ }[locale]);
    assert.ok(t.testFile.confirm(false, true).startsWith(`${t.testFile.confirm(false, false)} `));
    // The instructions name the buttons as they are written.
    assert.ok(t.testFile.done.includes(t.testFile.open) && t.testFile.lead.includes(t.testFile.give) && t.serverErrors[TEST_FILE_ERRORS.foreign].includes(t.testFile.give));
  }
});

function setup({ actor = { id: "t2", role: "teacher", accessToken: "token-2" }, error = null } = {}) {
  const inserted = [];
  const q = { select: () => q, single: async () => ({ data: error ? null : { id: "new" }, error }) };
  globalThis.fileMocks = { actor, tokens: [], db: { from: table => ({ insert: row => { inserted.push([table, row]); return q; } }) } };
  return inserted;
}
const call = (body, headers = {}) => POST(new Request("http://x", { method: "POST", body, headers }));

test("the import creates a draft that belongs to the signed-in teacher", async () => {
  const inserted = setup();
  const response = await call(file({ ...TEST, id: "old", owner_id: "t1", status: "published" }, { owner_id: "t1" }));
  assert.deepEqual([response.status, await response.json()], [200, { id: "new" }]);
  assert.deepEqual(inserted, [["web_tests", { owner_id: "t2", ...TEST, status: "draft" }]]);
  assert.deepEqual(globalThis.fileMocks.tokens, ["token-2"]);
});

test("students and strangers create nothing", async () => {
  for (const actor of [null, { id: "s1", role: "student", accessToken: "x" }]) {
    const inserted = setup({ actor });
    assert.equal((await call(file(TEST))).status, 401);
    assert.deepEqual(inserted, []);
  }
});

test("bad files are refused by the server with the reason, and a declared huge body is not even read", async () => {
  const inserted = setup();
  for (const [body, status, reason] of [["", 400, "damaged"], ["hello", 400, "foreign"], [file(TEST, { version: 2 }), 400, "version"], [file(one({ ...QUESTIONS[0], options: [] })), 400, "damaged"], ["x".repeat(MAX_TEST_FILE_BYTES + 1), 413, "size"]]) {
    const response = await call(body);
    assert.deepEqual([response.status, await response.json()], [status, { error: TEST_FILE_ERRORS[reason] }]);
  }
  globalThis.fileMocks.actor = { id: "t2", role: "teacher", accessToken: "x" };
  const unread = { headers: new Headers({ "content-length": String(MAX_TEST_FILE_BYTES + 1) }), text: () => assert.fail("the body was read") };
  assert.equal((await POST(unread)).status, 413);
  assert.deepEqual(inserted, []);
});

test("a failed save is reported, not hidden", async (t) => {
  t.mock.method(console, "error", () => {});
  setup({ error: { code: "42501" } });
  const response = await call(file(TEST));
  assert.deepEqual([response.status, await response.json()], [503, { error: "Could not create the test from the file." }]);
});
