import test from "node:test";
import assert from "node:assert/strict";
import { evaluate, tryEvaluate, latexToFormula, sameExpression, formulaNames } from "../lib/math-expr.ts";
import { instantiateProblem, problemIssue, drawValues } from "../lib/problem.ts";
import { grade, personalizedVariant, studentVariant, answerReview } from "../lib/assessment.ts";
import { questionProblem, isValidVariant } from "../lib/question-validation.ts";

const speed = {
  id: "p1", type: "problem", question: "A body moves at {v} m/s for {t} s. Find $s$.", correct_answer: "", explanation: "s = v * t = {v} * {t}", skill_tag: "motion",
  variables: [{ name: "v", min: 5, max: 20, step: 1 }, { name: "t", min: 2, max: 10, step: 2 }], formula: "v*t", unit: "m", tolerance: 1,
};
const variant = { title: "T", instructions: "", questions: [speed] };

test("the formula evaluator follows school arithmetic and never runs code", () => {
  assert.equal(evaluate("2+3*4"), 14);
  assert.equal(evaluate("(2+3)*4"), 20);
  assert.equal(evaluate("-2^2"), -4);
  assert.equal(evaluate("2^3^2"), 512);
  assert.equal(evaluate("2x", { x: 5 }), 10);
  assert.equal(evaluate("3(x+1)", { x: 1 }), 6);
  assert.equal(evaluate("12,5"), 12.5);
  assert.ok(Math.abs(evaluate("sqrt(16)+pi") - (4 + Math.PI)) < 1e-12);
  for (const bad of ["", "2+", "foo", "process.exit()", "constructor", "__proto__", "1 2", "2**3", "x".repeat(400)]) assert.equal(tryEvaluate(bad), null, bad);
  assert.equal(tryEvaluate("1/0"), null);
  assert.deepEqual(formulaNames("2*x + a*sqrt(b) + pi"), ["x", "a", "b"]);
});

test("LaTeX from the math field becomes a formula", () => {
  assert.equal(evaluate(latexToFormula("\\frac{1}{2}")), 0.5);
  assert.equal(evaluate(latexToFormula("\\frac{x+1}{2}"), { x: 3 }), 2);
  assert.equal(evaluate(latexToFormula("x^{2}+\\sqrt{x}"), { x: 4 }), 18);
  assert.equal(evaluate(latexToFormula("2\\cdot x"), { x: 4 }), 8);
  assert.equal(evaluate(latexToFormula("\\left(x+1\\right)^2"), { x: 2 }), 9);
  assert.equal(sameExpression("2*x+3", latexToFormula("3+2x"), ["x"]), true);
  assert.equal(sameExpression("2*x+3", latexToFormula("2x+4"), ["x"]), false);
  assert.equal(sameExpression("(x+1)^2", "x^2+2x+1", ["x"]), true);
});

test("a problem is valid only when its numbers and formula work", () => {
  assert.equal(problemIssue(speed), null);
  assert.equal(questionProblem(speed), null);
  assert.equal(questionProblem({ ...speed, formula: "v*q" }), "formula_invalid");
  assert.equal(questionProblem({ ...speed, formula: "" }), "formula_invalid");
  assert.equal(questionProblem({ ...speed, formula: "1/(v-5)" }), "formula_invalid", "division by zero at the low end");
  assert.equal(questionProblem({ ...speed, variables: [{ name: "v", min: 9, max: 5 }] }), "variables_invalid");
  assert.equal(questionProblem({ ...speed, variables: [{ name: "v", min: 1, max: 5, step: 0 }, speed.variables[1]] }), "variables_invalid");
  assert.equal(questionProblem({ ...speed, variables: [speed.variables[0], { name: "v", min: 1, max: 2 }] }), "variables_invalid");
  assert.equal(questionProblem({ ...speed, variables: [{ name: "sqrt", min: 1, max: 2 }] }), "variables_invalid");
  assert.equal(questionProblem({ ...speed, tolerance: 80 }), "tolerance_invalid");
  assert.equal(questionProblem({ ...speed, answer_kind: "expression" }), "formula_invalid", "an expression needs an unknown letter");
  assert.equal(isValidVariant(variant), true);
});

test("every student gets their own numbers, the same ones every time", () => {
  const token = "tok";
  const of = (student) => personalizedVariant(variant, token, student, true).questions[0];
  const a = of("student-a");
  assert.deepEqual(of("student-a"), a, "stable");
  const texts = new Set(Array.from({ length: 30 }, (_, i) => of(`s${i}`).question));
  assert.ok(texts.size > 10, "numbers differ between students");
  const { v, t } = drawValues(speed.variables, "x");
  assert.ok(v >= 5 && v <= 20 && Number.isInteger(v) && t % 2 === 0);
  assert.match(a.question, /^A body moves at \d+ m\/s for \d+ s\./);
  assert.equal(a.question.includes("{"), false);
  assert.equal(Number(a.correct_answer), Number(a.question.match(/at (\d+) m/)[1]) * Number(a.question.match(/for (\d+) s/)[1]));
  // Without randomizing, everyone gets the same numbers.
  assert.equal(personalizedVariant(variant, token, "a", false).questions[0].question, personalizedVariant(variant, token, "b", false).questions[0].question);
});

test("grading uses the numbers of the student who answered", () => {
  const mine = personalizedVariant(variant, "tok", "me", true);
  const right = mine.questions[0].correct_answer;
  const score = (answer) => grade(mine, { p1: answer }).per_question[0].score;
  assert.equal(score(right), 1);
  assert.equal(score(right.replace(".", ",")), 1);
  assert.equal(score(String(Number(right) * 1.005)), 1, "inside the 1% tolerance");
  assert.equal(score(String(Number(right) * 1.05)), 0);
  assert.equal(score(""), 0);
  assert.equal(score(undefined), 0);
  assert.equal(score("v*t"), 0);
  assert.equal(score("abc"), 0);
  assert.equal(grade(mine, { p1: right }).percentage, 100);
  assert.equal(grade(mine, { p1: right }).requires_manual_review, false);
});

test("an expression problem accepts any equivalent form", () => {
  const algebra = { id: "e1", type: "problem", answer_kind: "expression", question: "Simplify: {a}x + {a}x + {b}", correct_answer: "", explanation: "", skill_tag: "",
    variables: [{ name: "a", min: 2, max: 6 }, { name: "b", min: 1, max: 9 }], formula: "2*a*x+b" };
  assert.equal(questionProblem(algebra), null);
  const mine = personalizedVariant({ title: "T", instructions: "", questions: [algebra] }, "tok", "me", true);
  const [a, , b] = mine.questions[0].question.match(/\d+/g).map(Number);
  const score = (answer) => grade(mine, { e1: answer }).per_question[0].score;
  assert.equal(score(`${2 * a}x+${b}`), 1);
  assert.equal(score(`${b}+${2 * a}*x`), 1);
  assert.equal(score(`${2 * a}x+${b + 1}`), 0);
  assert.equal(score(`\\frac{${4 * a}x+${2 * b}}{2}`), 1);
});

test("students never receive the formula, the ranges or the right answer", () => {
  const student = studentVariant(personalizedVariant(variant, "tok", "me", true));
  const json = JSON.stringify(student);
  for (const secret of ["formula", "variables", "correct_answer", "v*t", "\"min\""]) assert.equal(json.includes(secret), false, secret);
  assert.match(student.questions[0].question, /m\/s/);
  // A problem the server cannot draw numbers for must not leak its recipe either.
  const broken = studentVariant({ title: "T", instructions: "", questions: [{ ...speed, formula: "" }] });
  assert.equal(JSON.stringify(broken).includes("variables"), false);
});

test("the review shows the student's own question and the right answer with its unit", () => {
  const mine = personalizedVariant(variant, "tok", "me", true);
  const result = grade(mine, { p1: "1" });
  const [item] = answerReview(mine, { p1: "1" }, result);
  assert.equal(item.correct, `${mine.questions[0].correct_answer} m`);
  assert.equal(item.score, 0);
  assert.equal(item.question.includes("{"), false);
});
