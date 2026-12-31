// Where the formulas are in a text, and how to say one without KaTeX.

/** Whether `body`, found between two dollar signs, is a formula and not the text between two prices ("$5 or $10", "5$ or 10$"). */
function isFormula(before: string, body: string, after: string): boolean {
  if (/[\\^]|_[^_\s]/.test(body)) return true;
  // A blank such as $___$, and a price followed by words.
  if (!/[\p{L}\d]/u.test(body) || /^\s*\d[\d\s.,]*\s\p{L}+\s/u.test(body)) return false;
  if (/^\s.*\s$/.test(body)) return !/\p{L}{2}|\p{Script=Cyrillic}/u.test(body) && !/\d\s?$/.test(before) && !/^\s?\d/.test(after);
  return !/^\s|\s$/.test(body) && !/^\d/.test(after) && (!/\d$/.test(before) || /^\p{L}/u.test(body));
}

/** The text split so that every second part is the LaTeX of a $...$ formula. */
export function mathParts(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let open = text.indexOf("$");
  while (open >= 0) {
    const close = text.indexOf("$", open + 1);
    if (close < 0) break;
    const body = text.slice(open + 1, close);
    if (body && !body.includes("\n") && isFormula(text.slice(0, open), body, text.slice(close + 1))) {
      parts.push(text.slice(start, open), body);
      start = close + 1;
      open = text.indexOf("$", start);
    } else open = close;
  }
  return [...parts, text.slice(start)];
}

export const hasMath = (text: string) => text.includes("$") && mathParts(text).length > 1;

const SUPERSCRIPT: Record<string, string> = { ...Object.fromEntries([..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((sign, i) => [i, sign])), "+": "⁺", "-": "⁻", n: "ⁿ", "°": "°" };
const SUBSCRIPT: Record<string, string> = { ...Object.fromEntries([..."₀₁₂₃₄₅₆₇₈₉"].map((sign, i) => [i, sign])), "+": "₊", "-": "₋" };
const COMMANDS: Record<string, string> = {
  ",": " ", ";": " ", ":": " ", " ": " ", "!": "", quad: " ", qquad: " ", left: "", right: "", displaystyle: "", "%": "%", "{": "{", "}": "}",
  cdot: "·", times: "×", div: "÷", pm: "±", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", infty: "∞", to: "→", in: "∈",
  circ: "°", degree: "°", angle: "∠", triangle: "△", perp: "⊥", parallel: "∥", cup: "∪", cap: "∩", varnothing: "∅", emptyset: "∅",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", varepsilon: "ε", epsilon: "ε", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", varphi: "φ", phi: "φ", omega: "ω", Delta: "Δ", Omega: "Ω",
  ...Object.fromEntries(["sin", "cos", "tan", "cot", "arcsin", "arccos", "arctan", "ln", "log", "lg", "min", "max"].map(name => [name, name])),
};
const CONTENT = new Set(["text", "mathrm", "mathbf", "mathit", "operatorname"]);
/** One number or one letter with its index or power needs no brackets. */
const single = (text: string) => /^(?:[\d.,]+|\p{L})[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ₀₁₂₃₄₅₆₇₈₉]*$/u.test(text) ? text : `(${text})`;

/** School LaTeX as a line of text: x^2 is x². Throws on anything it would have to guess. */
function latexText(latex: string): string {
  let i = 0;
  const script = (text: string, signs: Record<string, string>, mark: string) =>
    [...text].every(sign => signs[sign]) ? [...text].map(sign => signs[sign]).join("") : mark + (text.length > 1 ? `(${text})` : text);
  function argument(): string {
    while (latex[i] === " ") i += 1;
    if (latex[i] === "{") { i += 1; return sequence("}"); }
    if (latex[i] === "\\") return command().text;
    if (!latex[i] || "}^_&".includes(latex[i])) throw new Error("syntax");
    return latex[i++];
  }
  function command(): { text: string; built?: boolean } {
    const name = /^\\([A-Za-z]+|.)/.exec(latex.slice(i))?.[1];
    if (!name) throw new Error("syntax");
    i += name.length + 1;
    // "\left." draws nothing.
    if ((name === "left" || name === "right") && latex[i] === ".") throw new Error("unknown");
    if (Object.hasOwn(COMMANDS, name)) return { text: COMMANDS[name] };
    if (CONTENT.has(name)) return { text: argument() };
    if (/^[dt]?frac$/.test(name)) { const top = argument(); return { text: `${single(top)}/${single(argument())}`, built: true }; }
    if (name !== "sqrt") throw new Error("unknown");
    let degree = "";
    if (latex[i] === "[") { i += 1; degree = script(sequence("]"), SUPERSCRIPT, "^"); if (degree.startsWith("^")) throw new Error("unknown"); }
    return { text: `${degree}√${single(argument())}`, built: true };
  }
  function sequence(end: string): string {
    let out = "";
    let built = -1; // where a fraction or a root begins, while it is the last thing written
    while (i < latex.length && latex[i] !== end) {
      const sign = latex[i];
      if ("}&~".includes(sign)) throw new Error("syntax");
      const power = sign === "^" || sign === "_";
      if (power) i += 1;
      const piece = sign === "\\" ? command() : { text: power ? script(argument(), sign === "^" ? SUPERSCRIPT : SUBSCRIPT, sign) : sign === "{" ? argument() : latex[i++], built: false };
      // 1/2 before x or a power would read as another formula.
      if (built >= 0 && (power || /^[\p{L}\d(√]/u.test(piece.text))) out = `${out.slice(0, built)}(${out.slice(built).trimEnd()})`;
      if (piece.text.trim()) built = -1;
      const divided = piece.built && /[/÷:]\s*$/.test(out);
      // 1 1/2 is not 11/2, and x^a b is not x^ab.
      if (piece.built ? /[\p{L}\d)]$/u.test(out) : /[_^][\p{L}\d]$/u.test(out) && /^[\p{L}\d]/u.test(piece.text)) out += " ";
      if (piece.built && !divided) built = out.length;
      out += divided ? `(${piece.text})` : piece.text;
    }
    if (end && latex[i] !== end) throw new Error("syntax");
    i += end.length;
    return out.trim();
  }
  return sequence("").replace(/\s+/g, " ");
}

/** The text with its formulas in plain signs, for places that hold only text (a list option, an accessible name); null when a formula is too complex for that. */
export function mathPlain(text: string): string | null {
  try {
    return mathParts(text).map((part, i) => i % 2 ? latexText(part) : part).join("");
  } catch {
    return null;
  }
}
