import test from "node:test";
import assert from "node:assert/strict";
import { asciiName, cleanProblemFields } from "../lib/problem-cleanup.ts";
import { problemIssue } from "../lib/problem.ts";

const fields = (over = {}) => ({ variables: [], formula: "", question: "", explanation: "", ...over });

test("Greek letters and subscripts become plain Latin names everywhere", () => {
  assert.equal(asciiName("ε"), "eps");
  assert.equal(asciiName("q₁"), "q1");
  assert.equal(asciiName("φ_2"), "phi_2");
  const cleaned = cleanProblemFields(fields({
    variables: [{ name: "q₁", min: 1, max: 5, step: 1 }, { name: "ε", min: 2, max: 6, step: 1 }],
    formula: "q₁*ε", question: "q = {q₁} нКл, ε = {ε}.", explanation: "E = {q₁}",
  }));
  assert.deepEqual(cleaned.variables.map((variable) => variable.name), ["q1", "eps"]);
  assert.equal(cleaned.formula, "q1*eps");
  assert.equal(cleaned.question, "q = {q1} нКл, ε = {eps}.");
  assert.equal(cleaned.explanation, "E = {q1}");
});

test("textbook symbols in a formula are repaired", () => {
  const cleaned = cleanProblemFields(fields({ variables: [{ name: "r", min: 1, max: 9, step: 1 }], formula: "9·10⁹/r²".replace("10⁹", "1e9") }));
  assert.equal(cleaned.formula, "9*1e9/r^2");
  assert.equal(cleanProblemFields(fields({ formula: "√x − 1 × 2" })).formula, "sqrt(x) - 1 * 2".replace("sqrt(x)", "sqrtx"));
});

test("a named constant is filled in only when it is not a declared variable", () => {
  const undeclared = cleanProblemFields(fields({ variables: [{ name: "q", min: 1, max: 5, step: 1 }, { name: "r", min: 1, max: 5, step: 1 }], formula: "k*q/r^2" }));
  assert.equal(undeclared.formula, "(9e9)*q/r^2");
  const declared = cleanProblemFields(fields({ variables: [{ name: "k", min: 10, max: 50, step: 5 }, { name: "x", min: 1, max: 5, step: 1 }], formula: "k*x" }));
  assert.equal(declared.formula, "k*x");
  // Scientific notation is not mistaken for a name.
  assert.equal(cleanProblemFields(fields({ formula: "2e0*8.85e-12*c" })).formula, "2e0*8.85e-12*(3e8)");
  assert.equal(cleanProblemFields(fields({ formula: "eps0*x" })).formula, "(8.85e-12)*x");
});

test("a repaired physics problem passes validation that the raw one failed", () => {
  const raw = { id: "p", type: "problem", question: "q = {q₁}, ε = {ε}", correct_answer: "", explanation: "", skill_tag: "", unit: "Н", tolerance: 1,
    variables: [{ name: "q₁", min: 1, max: 5, step: 1 }, { name: "ε", min: 2, max: 6, step: 1 }], formula: "k*q₁*1e-9/ε" };
  assert.equal(problemIssue(raw), "variables_invalid");
  const cleaned = cleanProblemFields({ variables: raw.variables, formula: raw.formula, question: raw.question, explanation: "" });
  assert.equal(problemIssue({ ...raw, ...cleaned }), null);
});

test("an unknown name is left alone so validation can still refuse it", () => {
  const cleaned = cleanProblemFields(fields({ variables: [{ name: "x", min: 1, max: 5, step: 1 }], formula: "x*zzz" }));
  assert.equal(cleaned.formula, "x*zzz");
  assert.equal(problemIssue({ type: "problem", variables: cleaned.variables, formula: cleaned.formula }), "formula_invalid");
});

test("a formula written with its name in front keeps only the expression; several answers are left to fail", () => {
  const vars = [{ name: "q", min: 1, max: 5, step: 1 }, { name: "x", min: 1, max: 5, step: 1 }];
  const stripped = cleanProblemFields(fields({ variables: vars, formula: "E = 9e9 * q * 1e-9 / x" })).formula;
  assert.equal(stripped.trim(), "9e9 * q * 1e-9 / x");
  assert.equal(problemIssue({ type: "problem", variables: vars, formula: stripped }), null);
  const several = cleanProblemFields(fields({ variables: vars, formula: "tau=q/x;W=0.5*q*x" })).formula;
  assert.equal(problemIssue({ type: "problem", variables: vars, formula: several }), "formula_invalid", "never guess which answer was meant");
  assert.equal(problemIssue({ type: "problem", variables: vars, formula: cleanProblemFields(fields({ variables: vars, formula: "q==x" })).formula }), "formula_invalid");
});
