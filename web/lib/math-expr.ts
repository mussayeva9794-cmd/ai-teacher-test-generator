// A small, safe evaluator for the formulas of math and physics problems.
// It never runs code: the text is parsed into numbers, names, + - * / ^,
// brackets and a fixed list of functions. Used for the teacher's answer
// formula and for expressions a student types.

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, ln: Math.log, log: Math.log10, exp: Math.exp,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export type Scope = Record<string, number>;

type Token = { kind: "num"; value: number } | { kind: "name"; value: string } | { kind: "op"; value: string };

const MAX_LENGTH = 300;

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const text = source.replace(/,/g, ".").replace(/[−–]/g, "-").replace(/[×·]/g, "*");
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (/\s/.test(char)) { i += 1; continue; }
    const number = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(i));
    if (number) { tokens.push({ kind: "num", value: Number(number[0]) }); i += number[0].length; continue; }
    const name = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(text.slice(i));
    if (name) { tokens.push({ kind: "name", value: name[0] }); i += name[0].length; continue; }
    if ("+-*/^()".includes(char)) { tokens.push({ kind: "op", value: char }); i += 1; continue; }
    throw new Error("bad_character");
  }
  return tokens;
}

/** Evaluates a formula; throws on anything it does not understand. */
export function evaluate(source: string, scope: Scope = {}): number {
  if (source.length > MAX_LENGTH) throw new Error("too_long");
  const tokens = tokenize(source);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value: string) => peek()?.kind === "op" && peek().value === value;
  const take = (value: string) => { if (!isOp(value)) throw new Error("syntax"); pos += 1; };

  // expression = term { (+|-) term }
  function expression(): number {
    let value = term();
    while (isOp("+") || isOp("-")) { const op = tokens[pos++].value; const right = term(); value = op === "+" ? value + right : value - right; }
    return value;
  }
  // term = unary { (*|/|implicit) unary }; "2x" and "2(x+1)" multiply.
  function term(): number {
    let value = unary();
    for (;;) {
      if (isOp("*")) { pos += 1; value *= unary(); }
      else if (isOp("/")) { pos += 1; value /= unary(); }
      else if (peek()?.kind === "name" || isOp("(")) value *= power();
      else return value;
    }
  }
  function unary(): number {
    if (isOp("-")) { pos += 1; return -unary(); }
    if (isOp("+")) { pos += 1; return unary(); }
    return power();
  }
  // power = atom [^ unary], right-associative; -2^2 is -(2^2).
  function power(): number {
    const base = atom();
    if (isOp("^")) { pos += 1; return base ** unary(); }
    return base;
  }
  function atom(): number {
    const token = tokens[pos];
    if (!token) throw new Error("syntax");
    if (token.kind === "num") { pos += 1; return token.value; }
    if (token.kind === "name") {
      pos += 1;
      const lower = token.value.toLowerCase();
      if (Object.hasOwn(FUNCTIONS, lower) && isOp("(")) { take("("); const argument = expression(); take(")"); return FUNCTIONS[lower](argument); }
      if (Object.hasOwn(scope, token.value)) return scope[token.value];
      if (Object.hasOwn(CONSTANTS, lower)) return CONSTANTS[lower];
      throw new Error("unknown_name");
    }
    take("(");
    const value = expression();
    take(")");
    return value;
  }

  if (!tokens.length) throw new Error("empty");
  const result = expression();
  if (pos !== tokens.length) throw new Error("syntax");
  return result;
}

/** The finite number a formula gives, or null when it does not parse or is not finite. */
export function tryEvaluate(source: string, scope: Scope = {}): number | null {
  try {
    const value = evaluate(source, scope);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** The names a formula uses that are neither functions nor constants. */
export function formulaNames(source: string): string[] {
  try {
    return [...new Set(tokenize(source).flatMap((token, i, all) => {
      if (token.kind !== "name") return [];
      const lower = token.value.toLowerCase();
      const call = all[i + 1]?.kind === "op" && all[i + 1].value === "(";
      return (Object.hasOwn(FUNCTIONS, lower) && call) || Object.hasOwn(CONSTANTS, lower) ? [] : [token.value];
    }))];
  } catch {
    return [];
  }
}

/**
 * Turns what a math field gives (LaTeX) into a formula for evaluate().
 * Covers fractions, roots, powers and the usual symbols; anything else is
 * left as is and fails to parse, which counts as a wrong answer.
 */
export function latexToFormula(latex: string): string {
  let text = latex.replace(/\\left|\\right|\\,|\\;|\\!|\\ /g, "").replace(/\\cdot|\\times/g, "*").replace(/\\pi/g, "pi")
    .replace(/\\(sin|cos|tan|ln|log|exp|arcsin|arccos|arctan)/g, (_, name: string) => name.replace("arc", "a"));
  // Innermost-first: \frac{a}{b} -> ((a)/(b)), \sqrt{a} -> sqrt(a), x^{n} -> x^(n)
  for (let guard = 0; guard < 40; guard += 1) {
    const before = text;
    text = text.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\[([^\]]*)\]\{([^{}]*)\}/g, "(($2)^(1/($1)))")
      .replace(/\\sqrt\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\^\{([^{}]*)\}/g, "^($1)")
      .replace(/_\{[^{}]*\}/g, "")
      .replace(/\{([^{}]*)\}/g, "($1)");
    if (text === before) break;
  }
  // "\frac12" style shortcuts and \sqrt2
  return text.replace(/\\frac(\d)(\d)/g, "(($1)/($2))").replace(/\\sqrt(\d+)/g, "sqrt($1)").replace(/\^(\d)(?!\d)/g, "^$1");
}

/** Two numbers agree within a relative tolerance in percent (absolute near zero). */
export function numbersClose(expected: number, given: number, tolerancePercent: number): boolean {
  const allowed = Math.max(Math.abs(expected) * tolerancePercent / 100, 1e-9);
  return Math.abs(expected - given) <= allowed;
}

/** Whether two expressions are the same function: they agree at several points. */
export function sameExpression(expected: string, given: string, names: string[]): boolean {
  const points = [0.7, 1.3, 2.1, 3.4, -1.6, 0.35];
  let compared = 0;
  for (let k = 0; k < points.length; k += 1) {
    const scope: Scope = {};
    names.forEach((name, i) => { scope[name] = points[(k + i * 2) % points.length]; });
    const a = tryEvaluate(expected, scope);
    const b = tryEvaluate(given, scope);
    if (a === null) continue; // the expected value is undefined here (for example a root of a negative)
    if (b === null || !numbersClose(a, b, 0.0001)) return false;
    compared += 1;
  }
  return compared >= 2;
}
