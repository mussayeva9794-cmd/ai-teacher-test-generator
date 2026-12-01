import type { ProblemVariable, Question, TestVariant } from "./types";
import { formulaNames, latexToFormula, numbersClose, sameExpression, tryEvaluate, type Scope } from "./math-expr";

// Math and physics problems: the teacher writes the text with {name} places,
// the ranges of the numbers and the answer as a formula. Every student gets
// their own numbers, and the server computes the right answer from them.

export const MAX_VARIABLES = 6;
export const MAX_FORMULA_LENGTH = 200;
const RESERVED = new Set(["pi", "e", "sqrt", "abs", "sin", "cos", "tan", "asin", "acos", "atan", "ln", "log", "exp"]);

export type ProblemIssue = "variables_invalid" | "formula_invalid" | "unit_invalid" | "tolerance_invalid";

const stepOf = (variable: ProblemVariable) => variable.step ?? 1;

function valueCount(variable: ProblemVariable): number {
  return Math.floor((variable.max - variable.min) / stepOf(variable) + 1e-9) + 1;
}

/** The first thing wrong with the problem fields of a question, or null. */
export function problemIssue(question: Partial<Question>): ProblemIssue | null {
  const variables = question.variables ?? [];
  if (!Array.isArray(variables) || variables.length > MAX_VARIABLES) return "variables_invalid";
  const names = new Set<string>();
  for (const variable of variables) {
    if (!variable || typeof variable.name !== "string" || !/^[A-Za-z][A-Za-z0-9_]{0,9}$/.test(variable.name) ||
      RESERVED.has(variable.name.toLowerCase()) || names.has(variable.name)) return "variables_invalid";
    names.add(variable.name);
    const { min, max } = variable;
    const step = stepOf(variable);
    if (![min, max, step].every(Number.isFinite) || min > max || step <= 0 || Math.abs(min) > 1e6 || Math.abs(max) > 1e6 ||
      valueCount(variable) > 100000) return "variables_invalid";
  }
  const formula = question.formula;
  if (typeof formula !== "string" || !formula.trim() || formula.length > MAX_FORMULA_LENGTH) return "formula_invalid";
  const free = formulaNames(formula).filter(name => !names.has(name));
  const kind = question.answer_kind ?? "number";
  if (kind === "number" && free.length) return "formula_invalid";
  if (kind === "expression" && (!free.length || free.length > 3)) return "formula_invalid";
  // The formula must give a finite answer at the ends and the middle of every range.
  const sample = (pick: (variable: ProblemVariable) => number): Scope => Object.fromEntries(variables.map(v => [v.name, pick(v)]));
  for (const pick of [(v: ProblemVariable) => v.min, (v: ProblemVariable) => v.max, (v: ProblemVariable) => (v.min + v.max) / 2]) {
    const scope = sample(pick);
    // An expression answer still has its free names, so test it with one value for each.
    for (const name of free) scope[name] = 1.7;
    if (tryEvaluate(formula, scope) === null) return "formula_invalid";
  }
  if (question.unit !== undefined && (typeof question.unit !== "string" || question.unit.length > 30)) return "unit_invalid";
  if (question.tolerance !== undefined && (!Number.isFinite(question.tolerance) || question.tolerance < 0 || question.tolerance > 50)) return "tolerance_invalid";
  return null;
}

/** A seeded random generator: the same seed always gives the same numbers. */
export function seededRandom(seed: string): () => number {
  let state = [...seed].reduce((hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) >>> 0;
    state = Math.imul(state ^ (state >>> 13), 3266489909) >>> 0;
    return ((state ^ (state >>> 16)) >>> 0) / 4294967296;
  };
}

/** A number as short text: no float noise, no exponent for everyday sizes. */
export function formatNumber(value: number): string {
  return String(Number(value.toPrecision(10)));
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function fill(text: string, values: Record<string, number>): string {
  let result = text;
  for (const [name, value] of Object.entries(values)) result = result.replace(new RegExp(`\\{${escapeRegExp(name)}\\}`, "g"), formatNumber(value));
  return result;
}

/** The numbers one student gets, drawn from the seed. */
export function drawValues(variables: ProblemVariable[], seed: string): Record<string, number> {
  const next = seededRandom(seed);
  const values: Record<string, number> = {};
  for (const variable of variables) {
    const step = stepOf(variable);
    const index = Math.min(valueCount(variable) - 1, Math.floor(next() * valueCount(variable)));
    values[variable.name] = Number((variable.min + index * step).toPrecision(12));
  }
  return values;
}

/**
 * A problem with one student's numbers in the text and the right answer
 * filled in. Any other question is returned unchanged. The seed should
 * identify the student and the question.
 */
export function instantiateProblem(question: Question, seed: string): Question {
  if (question.type !== "problem" || problemIssue(question)) return question;
  const values = drawValues(question.variables ?? [], seed);
  const kind = question.answer_kind ?? "number";
  // An expression answer keeps its free names (the x of "2x+3") and only takes the drawn numbers.
  const answer = kind === "number"
    ? formatNumber(tryEvaluate(question.formula!, values) ?? 0)
    : question.formula!.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, name => Object.hasOwn(values, name) ? `(${formatNumber(values[name])})` : name);
  return {
    ...question,
    question: fill(question.question, values),
    explanation: fill(question.explanation ?? "", values),
    correct_answer: answer,
    // The student never needs the recipe; it stays out of the instance.
    variables: undefined, formula: undefined,
  };
}

/** 1 when the student's answer matches the instantiated problem, otherwise 0. */
export function checkProblemAnswer(question: Question, answer: unknown): number {
  if (question.type !== "problem" || typeof answer !== "string" || !answer.trim() || !question.correct_answer) return 0;
  if ((question.answer_kind ?? "number") === "number") {
    const given = tryEvaluate(answer);
    const expected = Number(question.correct_answer);
    return given !== null && Number.isFinite(expected) && numbersClose(expected, given, question.tolerance ?? 1) ? 1 : 0;
  }
  // A math field gives LaTeX; plain text such as 2*x+3 is accepted too.
  const given = answer.includes("\\") ? latexToFormula(answer) : answer;
  const free = formulaNames(question.correct_answer);
  return sameExpression(question.correct_answer, given, free) ? 1 : 0;
}

/**
 * A variant whose problems hold one set of numbers. The seed names the
 * student (or the printout); questions that are not problems are untouched.
 */
export function withProblemNumbers(variant: TestVariant, seed: string): TestVariant {
  if (!variant.questions.some((question) => question.type === "problem")) return variant;
  return { ...variant, questions: variant.questions.map((question) => instantiateProblem(question, `${seed}:${question.id}`)) };
}
