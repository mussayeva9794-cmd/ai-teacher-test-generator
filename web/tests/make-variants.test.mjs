import test from "node:test";
import assert from "node:assert/strict";
import { grade, isValidVariant } from "../lib/assessment.ts";
import { crosswordWords } from "../lib/crossword.ts";
import { keepsOptionOrder, makeVariants } from "../lib/make-variants.ts";
import { taskKey } from "../lib/mistakes-test.ts";
import { answerRow, correctLabel, scrambledItems } from "../lib/print-sheet.ts";
import { instantiateProblem, withProblemNumbers } from "../lib/problem.ts";
import { questionDifficulty } from "../lib/question-difficulty.ts";
import { questionPoints, rubricIsStale } from "../lib/rubric.ts";

const base = { explanation: "", skill_tag: "s", correct_answer: "" };
const choice = (id, question = `Question ${id}`, options = ["w", "x", "y", "z"], extra = {}) => ({ ...base, id, type: "multiple_choice", question, options, correct_answer: options[0], ...extra });
const every = [
  choice("c"),
  { ...base, id: "m", type: "multiple_select", question: "Even?", options: ["2", "3", "4", "5"], correct_answers: ["2", "4"] },
  { ...base, id: "t", type: "true_false", question: "Is it?", options: ["True", "False"], correct_answer: "False" },
  { ...base, id: "p", type: "matching", question: "Match", pairs: [["a1", "r3"], ["a2", "r1"], ["a3", "r2"], ["a4", "r4"]].map(([left, right]) => ({ left, right })) },
  { ...base, id: "o", type: "ordering", question: "Order", items: ["one", "two", "three", "four", "five"] },
  { ...base, id: "s", type: "short_answer", question: "Capital?", correct_answer: "Astana" },
  { ...base, id: "n", type: "problem", question: "v = {v}. Twice?", formula: "v*2", variables: [{ name: "v", min: 2, max: 900 }] },
];
const variant = (questions, extra = {}) => ({ title: "T", instructions: "I", questions, ...extra });
const LETTERS = ["B", "C", "D"];
const of = (made, letter) => made[`Variant ${letter}`];
const bare = id => id.replace(/-v[bcd]$/, "");
const shown = v => JSON.stringify(v.questions.map(q => [q.question, q.options, q.pairs, scrambledItems(q)]));

const answerTo = q => q.type === "matching" ? Object.fromEntries(q.pairs.map(p => [p.left, p.right]))
  : q.type === "ordering" ? q.items : q.type === "multiple_select" ? q.correct_answers : q.correct_answer;

test("every type keeps its answer: the answers of A score 100% in B, C and D", () => {
  const source = variant(every, { sources: [{ label: "Book" }], source_text: "text" });
  const before = structuredClone(source);
  const made = makeVariants(source);
  assert.deepEqual(source, before);
  assert.deepEqual(Object.keys(made), ["Variant A", "Variant B", "Variant C", "Variant D"]);
  assert.equal(made["Variant A"], source);
  const right = Object.fromEntries(every.map(q => [q.id, answerTo(q)]));
  for (const letter of LETTERS) {
    const copy = of(made, letter);
    assert.ok(isValidVariant(copy));
    assert.deepEqual([copy.title, copy.instructions, copy.sources, copy.source_text], ["T", "I", source.sources, "text"]);
    const ready = withProblemNumbers(copy, "tok");
    const answers = Object.fromEntries(ready.questions.map(q => [q.id, q.type === "problem" ? q.correct_answer : right[bare(q.id)]]));
    assert.equal(grade(ready, answers).percentage, 100);
    // The same tasks for the statistics, the mistakes test and the crossword.
    assert.deepEqual(copy.questions.map(taskKey).sort(), every.map(taskKey).sort());
    // The printed key marks the right options where they are now printed.
    for (const q of copy.questions.filter(item => item.options)) {
      const wanted = q.type === "multiple_select" ? q.correct_answers : [q.correct_answer];
      assert.deepEqual(answerRow(q, "ABCDEF").marked.map(i => q.options[i]).sort(), [...wanted].sort());
      for (const text of wanted) assert.ok(correctLabel(q, "ABCDEF").includes(`${"ABCDEF"[q.options.indexOf(text)]}) ${text}`));
    }
  }
  assert.equal(crosswordWords(made).length, crosswordWords({ "Variant A": source }).length);
});

test("the four variants differ, are always the same for the same test, and rarely repeat a place", () => {
  for (const count of [2, 3, 5, 10, 50]) {
    const source = variant(Array.from({ length: count }, (_, i) => choice(`q${i}`)));
    const made = makeVariants(source);
    assert.equal(new Set(Object.values(made).map(shown)).size, 4, String(count));
    assert.deepEqual(made, makeVariants(structuredClone(source)));
    for (const letter of LETTERS) assert.ok(isValidVariant(of(made, letter)));
  }
  const flags = n => variant(Array.from({ length: n }, (_, i) => ({ ...every[2], id: `t${i}`, question: `Claim ${"abcdefgh"[i]}` })));
  assert.equal(new Set(Object.values(makeVariants(flags(3))).map(shown)).size, 4);
  const eight = Object.values(makeVariants(flags(8))).map(v => v.questions.map(q => bare(q.id)));
  const repeats = eight.flatMap((ids, i) => eight.slice(i + 1).map(other => ids.filter((id, at) => id === other[at]).length));
  assert.ok(repeats.reduce((a, b) => a + b, 0) <= 3, repeats.join());
});

test("nothing is offered where four variants cannot be made", () => {
  assert.equal(makeVariants(variant([choice("q")])), null);
  // Two true/false questions have only two orders.
  assert.equal(makeVariants(variant([every[2], { ...every[2], id: "t2", question: "And this?" }])), null);
  for (const written of [
    { ...base, id: "d", type: "dictation", dictation_mode: "copy", question: "Copy", correct_answer: "The cat." },
    { ...base, id: "e", type: "essay", question: "Write", criteria: [{ name: "Content", points: 5 }] },
  ]) assert.equal(makeVariants(variant([...every, written])), null);
  // The teacher is still typing: no crash.
  makeVariants(variant([choice("q", "", ["", "", "", ""]), { ...base, id: "x", type: "ordering", question: "", items: ["", "", ""] }, { ...base, id: "y", type: "problem", question: "" }]));
});

test("options about other options, yes/no and options named by a letter keep their order", () => {
  for (const option of [
    "All of the above", "None of the above.", "Both A and B", "A and B", "Neither is correct", "Все перечисленные", "Всё вышеперечисленное", "Все ответы верны", "Оба варианта",
    "А и Б", "A, C", "1 и 3", "только А", "Ни один из них", "Нет правильного ответа", "Верного ответа нет", "И то, и другое", "Все варианты верны",
    "барлығы дұрыс", "Барлық жауаптар дұрыс", "Бәрі дұрыс", "A және B", "А мен Б", "Екеуі де дұрыс", "Ешқайсысы", "Дұрыс жауап жоқ", "Жоғарыда аталғандардың бәрі",
    "Дұрыс жауабы жоқ", "Дұрыс нұсқа жоқ", "Төртеуі де дұрыс", "Все три", "Все они", "Все вместе", "Правильны все", "All three", "All these", "A & B",
  ]) assert.ok(keepsOptionOrder(choice("q", "?", ["w", "x", option])), option);
  for (const options of [["Да", "Нет"], ["Верно", "Неверно"], ["Дұрыс", "Бұрыс"]]) assert.ok(keepsOptionOrder(choice("q", "?", options)));
  for (const explanation of ["Правильный ответ: B, потому что", "Дұрысы — B нұсқасы", "Option C is wrong", "Ответ — B", "Дұрыс жауап — Б", "Правильный ответ под буквой Б", "The correct one is B"]) assert.ok(keepsOptionOrder(choice("q", "?", undefined, { explanation })), explanation);
  for (const options of [["1,5", "2,5", "3.5"], ["Астана", "Алматы", "Абай"], ["Все животные", "Рыбы", "Птицы"], ["$a+b$", "$ab$", "3/4"], ["а", "о", "и"], ["витамин A", "витамин B", "железо"]])
    assert.ok(!keepsOptionOrder(choice("q", "Выберите ответ. А теперь подумайте", options)), options.join());
  for (const explanation of ["Vitamin B is the correct vitamin here", "Витамин B полезен", "Пишется буква Е", "Верно, ведь Астана — столица"]) assert.ok(!keepsOptionOrder(choice("q", "?", undefined, { explanation })), explanation);
  assert.ok(!keepsOptionOrder(choice("q", "?", ["Все реки", "Всегда", "All rivers"])));
  const questions = Array.from({ length: 6 }, (_, i) => choice(`q${i}`, `Task ${"abcdef"[i]}`, ["w", "x", "y", "All of the above"]));
  for (const letter of LETTERS) for (const q of of(makeVariants(variant(questions)), letter).questions) assert.equal(q.options.at(-1), "All of the above");
});

test("a question about a text or the previous one stays after it; one that names numbers keeps the whole order", () => {
  const texts = ["One", "Read: the cat sat", "Who sat, according to the text?", "What did you answer in the previous question?", "Two", "Three"];
  const made = makeVariants(variant(texts.map((text, i) => choice(`q${i}`, text))));
  const orders = LETTERS.map(letter => of(made, letter).questions.map(q => bare(q.id)));
  for (const order of orders) assert.ok(order.join().includes("q1,q2,q3"), order.join());
  assert.notEqual(orders[0].join(), "q0,q1,q2,q3,q4,q5");
  for (const text of ["Используйте ответ на вопрос 1", "3-сұраққа қараңыз", "Use question 1"]) {
    const kept = makeVariants(variant([choice("q0"), choice("q1", "Next"), choice("q2", text)].map((q, i) => ({ ...q, question: i ? q.question : "First" }))));
    for (const letter of LETTERS) assert.deepEqual(of(kept, letter).questions.map(q => bare(q.id)), ["q0", "q1", "q2"], text);
  }
});

test("rows of the assessment table follow their questions", () => {
  const rows = [1, 2, 2, 3, 4].map((task, i) => ({ task, criterion: `c${task}`, descriptor: `d${i}`, points: i + 1 }));
  const source = variant(["a", "b", "c", "d"].map(id => choice(id, `Name ${id}`)), { assessment: { kind: "sor", rows } });
  const worth = v => Object.fromEntries([...questionPoints(v)].map(([id, points]) => [bare(id), points]));
  const made = makeVariants(source);
  for (const letter of LETTERS) {
    const copy = of(made, letter);
    assert.equal(rubricIsStale(copy), false);
    assert.deepEqual(worth(copy), worth(source));
    assert.deepEqual(copy.assessment.rows.map(row => row.task), [1, 2, 3, 4].flatMap(n => copy.assessment.rows.filter(row => row.task === n).map(() => n)));
    for (const row of copy.assessment.rows) assert.equal(row.criterion, `c${"abcd".indexOf(bare(copy.questions[row.task - 1].id)) + 1}`);
  }
  // A row whose question was deleted is not moved onto another one.
  const stale = makeVariants({ ...source, assessment: { kind: "sor", rows: [...rows, { ...rows[0], task: 9 }] } });
  assert.equal(of(stale, "B").assessment.rows.filter(row => row.task === 9).length, 1);
});

test("a replaced question keeps the difficulty it had when the test had one variant", () => {
  const source = variant([choice("hard-m1"), choice("easy-m2"), choice("manual-1")]);
  const made = makeVariants(source);
  for (const [name, { questions }] of Object.entries(made)) for (const { id } of questions)
    assert.equal(questionDifficulty(made, name, id), questionDifficulty({ "Variant A": source }, "Variant A", bare(id)));
  // Also after every question of one or two of the made variants was replaced.
  for (const replaced of [["Variant B"], ["Variant B", "Variant C"], ["Variant D"]]) {
    const later = { ...made, ...Object.fromEntries(replaced.map(name => [name, variant([choice("easy-r1"), choice("hard-r2")])])) };
    assert.deepEqual(["Variant A", "Variant B", "Variant C"].map(name => questionDifficulty(later, name, "hard-m1")), ["hard", "hard", "hard"]);
  }
});

test("problems alone make variants too: each prints its own numbers", () => {
  const problem = every.at(-1);
  const made = makeVariants(variant([problem, { ...problem, id: "n2", question: "w = {v}. Twice?" }]));
  const numbers = Object.entries(made).map(([name, v]) => v.questions.map(q => instantiateProblem(q, `print:${name}:${q.id}`).question).sort().join());
  assert.equal(new Set(numbers).size, 4);
});
