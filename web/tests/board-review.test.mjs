import test from "node:test";
import assert from "node:assert/strict";
import { analyzeVariant } from "../lib/analytics.ts";
import { grade } from "../lib/assessment.ts";
import { boardItems, isCorrectOption } from "../lib/board-review.ts";

const base = { explanation: "", skill_tag: "", correct_answer: "" };
const choice = { ...base, id: "c", type: "multiple_choice", question: "2 + 2?", options: ["3", "4"], correct_answer: "4" };
const many = { ...base, id: "m", type: "multiple_select", question: "Primes?", options: ["2", "3", "4"], correct_answers: ["2", "3"] };
const open = { ...base, id: "o", type: "short_answer", question: "Capital?", correct_answer: "Astana" };
const problem = { ...base, id: "p", type: "problem", question: "v = {v}, t = {t}. Path?", explanation: "{v} * {t}", formula: "v*t", variables: [{ name: "v", min: 2, max: 9 }, { name: "t", min: 2, max: 9 }] };
const essay = { ...base, id: "e", type: "essay", question: "My summer", correct_answer: "Private notes", criteria: [{ name: "Content", points: 5 }] };
const stat = (id, average, wrongAnswers = []) => ({ id, number: 1, text: "", type: null, average, graded: 3, unanswered: 0, wrongAnswers, level: null });
const ids = (stats, questions) => boardItems(stats, questions, []).map(item => item.question.id);

test("the board keeps the given order and only questions with a mistake", () => {
  assert.deepEqual(ids([stat("m", 0.2), stat("c", 0.5), stat("o", 1), stat("p", null)], [choice, many, open, problem]), ["m", "c"]);
  assert.deepEqual(boardItems([stat("m", 0.2), stat("c", 0.5)], [choice, many], []).map(item => item.partial), [true, false]);
});

test("removed, broken and re-keyed questions and essays stay off the board", () => {
  assert.deepEqual(ids([stat("gone", 0), stat("e", 0), stat("c", 0)], [essay, { ...choice, correct_answer: "7" }]), []);
  assert.deepEqual(ids([stat("c", 0.3, [{ answer: "4", count: 2 }])], [choice]), [], "students were marked wrong for today's right answer");
});

test("a problem becomes one consistent example with its own answer", () => {
  const [{ question, example }] = boardItems([stat("p", 0.4)], [problem], []);
  const [v, t] = question.question.match(/\d+/g).map(Number);
  assert.equal(example, true);
  assert.equal(question.correct_answer, String(v * t));
  assert.equal(question.explanation, `${v} * ${t}`);
  assert.equal(boardItems([stat("p", 0.4)], [{ ...problem, question: "2 * 3?", formula: "2*3", variables: [] }], [])[0].example, false);
});

// Answers graded and analysed by the real code, one attempt per answer.
const board = (question, answers, review = result => result) => {
  const attempts = answers.map(answer => ({ [question.id]: answer })).map((given, i) => ({ id: `a${i}`, student_name: `S${i}`, variant_name: "A", answers: given,
    result: review(grade({ title: "T", instructions: "", questions: [question] }, given)) }));
  const data = analyzeVariant("A", attempts, [question]);
  return boardItems(data.questions, [question], data.rows).map(item => item.average);
};

test("ticking only some of the right options does not look like a changed key", () => {
  assert.deepEqual(many.options.filter(option => isCorrectOption(many, option)), ["2", "3"]);
  assert.deepEqual(choice.options.filter(option => isCorrectOption(choice, option)), ["4"]);
  assert.deepEqual(board(many, [["2"], ["2", "3"]]), [0.75]);
  // The whole of today's key, in the order this student saw, was graded by an older key.
  assert.deepEqual(board(many, [["3", "2"]], () => ({ per_question: [{ id: "m", score: 0 }] })), []);
});

test("short answers the average leaves out bring the question up without a percentage", () => {
  const wrong = Array(20).fill("Almaty");
  assert.deepEqual(board(open, ["Astana", ...wrong]), [null]);
  assert.deepEqual(board(open, ["Astana", "", ...wrong]), [null]);
  assert.deepEqual(board(open, wrong), [null]);
  // What the review route stores once the teacher has set the total by hand.
  assert.deepEqual(board(open, ["Astana", ...wrong], result => ({ ...result, per_question: result.per_question.map(row => (
    { ...row, score: null, requires_manual_review: false, ...(row.requires_manual_review ? {} : { auto_score: row.score }) })) })), [null]);
  assert.deepEqual(board(open, ["Astana", ""]), [0.5]);
  const stats = [stat("o", 0.1), stat("m", 0.2), stat("c", 0.5), stat("p", null)].map((item, i) => ({ ...item, number: i + 1 }));
  assert.deepEqual(boardItems(stats, [choice, many, open, problem], [{ cells: [null, 0, 0, null] }]).map(item => item.question.id), ["m", "c", "o", "p"]);
  assert.deepEqual(board(open, ["Astana", "astana"]), []);
  assert.deepEqual(board(open, []), []);
});
