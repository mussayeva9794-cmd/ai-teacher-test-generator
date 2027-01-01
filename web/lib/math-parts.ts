// Where the formulas are in a text, and how to say one without KaTeX.

// Prose between two prices: "and", "до", but not a single letter such as x.
const WORDS = /\p{L}{2}|\p{Script=Cyrillic}/u;

/** Whether `body`, found between two dollar signs, is clearly not a formula: a blank such as $___$, or the text between two prices. */
function isMoney(before: string, body: string, after: string): boolean {
  if (/[\\^]|_[^_\s]/.test(body)) return false;
  if (/^[_\s]+$/.test(body)) return true;
  // "$5 and $10", "$5-$10", "$5, $x$": a number, then words or separators up to the next sign.
  const rest = /^\s?\d+(?:[.,\s]\d+)*[kKMкК]?(?![\d\p{L}])(.*[\s\-–—/(,;:+])$/u.exec(body)?.[1];
  if (rest && (/^\s?\d/.test(after) || /^[\p{L}\\].*\$/u.test(after)) && (WORDS.test(rest) || /^[\s\-–—/(,;:+=<>_]+$/.test(rest))) return true;
  // "5$ or 10$", "5 $, 10 $", "5$ and $x$": words or separators from one price to the next.
  if (/\d$/.test(before) && /^\s*[\-–—/(,;:+<>=].*\d\s?$/.test(body) && !/^\(.*\)/.test(body) && (WORDS.test(body) || !/\p{L}/u.test(body))) return true;
  // "$10 × 3 = $30", "P = $5, Q = $10": a price, then a sign right before the next one; $2x = $ and $2 x = $ are not prices.
  if (/^\d/.test(after) && /^\s?\d+(?:[.,\s]\d+)*[kKMкК]?(?![\d\p{L}]|\s?[A-Za-z](?!\p{L})).*[=+\-×÷·→,;:|&≈…]\s*(?:[A-Za-z]\s*=\s*)?$/u.test(body)) return true;
  if (!/(?:\d\s?|_)$/.test(before)) return false;
  if (/^\s*[,;]\s*(?:\p{L}{2,}\s+)*\d[\d\s.,]*$/u.test(body)) return true;
  // Without a second price ("5$ and $x$") the next sign must open something: "2$ см $" is a formula.
  return /^[,;]?\s+(?!(?:sin|cos|tan|cot|tg|ctg|log|lg|ln|min|max)\s)(?:\p{L}{2,}|\p{Script=Cyrillic})\s(?:.*\d\s?)?$/u.test(body) && (/\d\s?$/.test(body) || /^[\p{L}\d\\_]/u.test(after));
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
    if (body && !body.includes("\n") && !isMoney(text.slice(0, open), body, text.slice(close + 1))) {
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
export { SUBSCRIPT, SUPERSCRIPT };
const COMMANDS: Record<string, string> = {
  ",": " ", ";": " ", ":": " ", " ": " ", "!": "", quad: " ", qquad: " ", left: "", right: "", displaystyle: "", "%": "%", "{": "{", "}": "}",
  cdot: "·", times: "×", div: "÷", pm: "±", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", infty: "∞", to: "→", in: "∈",
  circ: "°", degree: "°", angle: "∠", triangle: "△", perp: "⊥", parallel: "∥", cup: "∪", cap: "∩", varnothing: "∅", emptyset: "∅",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", varepsilon: "ε", epsilon: "ε", eta: "η", theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", rho: "ρ",
  sigma: "σ", tau: "τ", varphi: "φ", phi: "φ", omega: "ω", Delta: "Δ", Omega: "Ω",
  ...Object.fromEntries("sin cos tan cot arcsin arccos arctan ln log lg min max".split(" ").map(name => [name, name])),
};
const POWERS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ°";
const NAME = /(?:sin|cos|tan|cot|tg|ln|log|lg|min|max)$/;
// A function name with its index or power, whose argument comes next.
const NAME_END = /(?:sin|cos|tan|cot|tg|ln|log|lg)(?:[_^](?:\([^()]*\)|.)|[⁰¹²³⁴⁵⁶⁷⁸⁹⁻₀₁₂₃₄₅₆₇₈₉]*)\s*$/u;
// The same with an argument after it: "sin x 1/2" could be read in two ways.
const NAME_USED = /(?:sin|cos|tan|cot|tg|ln|log|lg)(?:[_^]\([^()]*\))?[^+\-=<>≤≥≠≈·×÷±,;()]*[^\s+\-=<>≤≥≠≈·×÷±,;()]\s*$/;
const CONTENT = new Set(["text", "mathrm", "mathbf", "mathit", "operatorname"]);
/** One number or one letter with its index or power needs no brackets. */
const single = (text: string) => { if (!text) throw new Error("syntax"); return /^(?:[\d.,]+|\p{L})[⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ₀₁₂₃₄₅₆₇₈₉]*$/u.test(text) ? text : `(${text})`; };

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
    const under = argument();
    return { text: `${degree}√${[...POWERS].some(sign => under.includes(sign)) ? `(${under})` : single(under)}`, built: true };
  }
  /** Braces that change nothing: {,} or {x}. Any other group could lose its borders. */
  function group(): string {
    const text = argument();
    if (!/^(?:\d*|.)$/u.test(text)) throw new Error("group");
    return text;
  }
  function sequence(end: string): string {
    let out = "";
    let last = ""; // "^" or "_" while a power or an index is the last thing written
    let built = -1; // where a fraction or a root begins, while it is the last thing written
    while (i < latex.length && latex[i] !== end) {
      const sign = latex[i];
      if ("}&~".includes(sign)) throw new Error("syntax");
      const power = sign === "^" || sign === "_";
      if (power) i += 1;
      const piece = sign === "\\" ? command() : { text: power ? script(argument(), sign === "^" ? SUPERSCRIPT : SUBSCRIPT, sign) : sign === "{" ? group() : latex[i++], built: false };
      // 1/2 before x or a power would read as another formula.
      if (built >= 0 && (power || /^[\p{L}\d(√[|!'°%]/u.test(piece.text))) out = `${out.slice(0, built)}(${out.slice(built).trimEnd()})`;
      if (piece.text.trim()) built = -1;
      // Two powers in a row would read as one, and a_n² as a power of the index.
      if (power && last === sign || last && /[_^](?:.|\(.*\))$/u.test(out) && (power || /^[!'°%]/.test(piece.text))) throw new Error("unclear");
      if (piece.text.trim()) last = power ? sign : "";
      if (piece.built && piece.text.includes("/") && !NAME_END.test(out) && NAME_USED.test(out)) throw new Error("unclear");
      const divided = piece.built && (/[/÷:]\s*$/.test(out) || piece.text.includes("/") && NAME_END.test(out));
      // 1 1/2 is not 11/2, and x^a b is not x^ab.
      if (piece.built ? /[\p{L}\d)⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ₀₁₂₃₄₅₆₇₈₉]$/u.test(out) : /^[\p{L}\d]/u.test(piece.text) && (/[_^][\p{L}\d]$/u.test(out) || NAME.test(out) || NAME.test(piece.text) && /\p{L}$/u.test(out))) out += " ";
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
