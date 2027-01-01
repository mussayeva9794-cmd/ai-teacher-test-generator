import katex from "katex";
import { textRun, xmlText } from "./docx";
import { SUBSCRIPT, SUPERSCRIPT, mathPlain } from "./math-parts";

// LaTeX as an editable Word formula: KaTeX's MathML elements become Word's own (OMML); an unknown one keeps its contents.

const FONT = `<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr>`;
const run = (text: string, props = "") => `<m:r><m:rPr>${props}</m:rPr>${FONT}<m:t xml:space="preserve">${xmlText(text)}</m:t></m:r>`;
const textOf = (node?: Element | null) => (node?.textContent ?? "").replace(/∣/g, "|");
const isFence = (node?: Element) => node?.localName === "mo" && node.getAttribute("fence") === "true";
// Accents as KaTeX writes them and the combining characters Word expects.
const ACCENTS: Record<string, string> = { "^": "\u0302", "~": "\u0303", "˙": "\u0307", "¨": "\u0308", "→": "\u20D7" };
const NUMBER_SETS: Record<string, string> = { C: "ℂ", N: "ℕ", Q: "ℚ", R: "ℝ", Z: "ℤ" };

function token(node: Element): string {
  const text = textOf(node);
  // KaTeX puts an invisible "apply function" character between sin and x.
  if (text === "\u2061") return node.nextElementSibling ? run("\u2009") : "";
  const variant = node.getAttribute("mathvariant");
  if (variant === "double-struck") return run(NUMBER_SETS[text] ?? text);
  // LibreOffice reads a bare "lim" or an unpaired "[" as its own command, so these are plain text.
  const plain = node.localName === "mi" ? text.length > 1 || text === "|" : /^[|[\]%#&"]$/.test(text);
  if (plain || node.localName === "mtext") return run(text, "<m:nor/>");
  const italic = node.localName === "mi" && !variant;
  return text && run(text, `<m:sty m:val="${variant === "bold" ? "b" : italic ? "i" : "p"}"/>`);
}

function omml(node: Element): string {
  const tag = node.localName;
  const children = [...node.children];
  const all = (nodes: Element[]) => nodes.map(omml).join("");
  // Word draws a dotted box in an empty place, so it gets an invisible space.
  const put = (name: string, content: string) => `<m:${name}>${content || run("\u200B")}</m:${name}>`;
  const child = (name: string, i: number) => put(name, children[i] ? omml(children[i]) : "");
  switch (tag) {
    case "mi": case "mn": case "mo": case "mtext": return token(node);
    case "mspace": return parseFloat(node.getAttribute("width") ?? "1") >= 0.4 ? run("\u2003", "<m:nor/>") : "";
    case "annotation": case "mphantom": return "";
    case "mfrac": return `<m:f>${node.getAttribute("linethickness") === "0px" ? `<m:fPr><m:type m:val="noBar"/></m:fPr>` : ""}${child("num", 0)}${child("den", 1)}</m:f>`;
    case "msup": return `<m:sSup>${child("e", 0)}${child("sup", 1)}</m:sSup>`;
    case "msub": return `<m:sSub>${child("e", 0)}${child("sub", 1)}</m:sSub>`;
    case "msubsup": return `<m:sSubSup>${child("e", 0)}${child("sub", 1)}${child("sup", 2)}</m:sSubSup>`;
    case "msqrt": return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${put("e", all(children))}</m:rad>`;
    case "mroot": return `<m:rad>${child("deg", 1)}${child("e", 0)}</m:rad>`;
    case "munderover": return `<m:limUpp><m:e><m:limLow>${child("e", 0)}${child("lim", 1)}</m:limLow></m:e>${child("lim", 2)}</m:limUpp>`;
    case "mover": case "munder": {
      const mark = textOf(children[1]);
      if (mark === "‾" || mark === "ˉ") return `<m:bar><m:barPr><m:pos m:val="${tag === "mover" ? "top" : "bot"}"/></m:barPr>${child("e", 0)}</m:bar>`;
      if (node.getAttribute("accent") === "true") return `<m:acc><m:accPr><m:chr m:val="${xmlText(ACCENTS[mark] ?? mark)}"/></m:accPr>${child("e", 0)}</m:acc>`;
      return put(tag === "mover" ? "limUpp" : "limLow", child("e", 0) + child("lim", 1));
    }
    case "mtable": {
      const columns = Math.max(...children.map(row => row.children.length));
      const rows = children.map(row => `<m:mr>${Array.from({ length: columns }, (_, i) => put("e", row.children[i] ? omml(row.children[i]) : "")).join("")}</m:mr>`);
      return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${columns}"/><m:mcJc m:val="left"/></m:mcPr></m:mc></m:mcs></m:mPr>${rows.join("")}</m:m>`;
    }
  }
  if (children.length > 1 && isFence(children[0])) {
    // A system of equations has only the opening bracket.
    const closing = isFence(children.at(-1)) ? children.pop()! : null;
    return `<m:d><m:dPr><m:begChr m:val="${xmlText(textOf(children[0]))}"/><m:endChr m:val="${xmlText(textOf(closing))}"/></m:dPr>${put("e", all(children.slice(1)))}</m:d>`;
  }
  return all(children);
}

const mathOf = (latex: string) => new DOMParser().parseFromString(
  katex.renderToString(latex, { output: "mathml", throwOnError: false, trust: false, strict: "ignore" }), "text/html").querySelector("math");
/** A formula Word can edit; LaTeX that KaTeX cannot read stays as it was typed. */
export function formulaRun(latex: string): string {
  const math = mathOf(latex);
  return math ? `<m:oMath>${omml(math)}</m:oMath>` : textRun(`$${latex}$`);
}

/** A number, one letter with an index, or what is in brackets already needs no brackets. */
const bracketed = (text: string) => /^(?:[\d.,]+|\p{L}[₀-₉]*|\([^()]*\))$/u.test(text) ? text : `(${text})`;
// Signs KaTeX does not use, until settle() sees the neighbours: OPEN and CLOSE stand around a root or a fraction, WORD around sin, log and the like.
const OPEN = "\uF000", CLOSE = "\uF001", WORD = "\uF002";
/** A power or an index needs brackets around any longer base: (x²)³, (ab)². An empty base, as in ²H, is kept apart from the sign on its left. */
const baseOf = (text: string) => /^(?:[\d.,]+|.\p{M}?|\uF002[\p{L}\s]+\uF002|\uF000[^\uF000\uF001]*\uF001|\([^()]*\))$/u.test(text) ? text : text ? `(${text})` : " ";
function script(text: string, signs: Record<string, string>, mark: string): string {
  const small = [...text.replace(/−/g, "-").replace("∘", "°")].map(sign => sign === "′" ? sign : signs[sign]);
  return small.every(Boolean) ? small.join("") : `${mark}(${text})`;
}
/** MathML in one line of text. It brackets more than a person would, so nothing can be read in two ways. */
function lineOf(node: Element): string {
  const children = [...node.children];
  const text = textOf(node);
  const parts = children.map(lineOf);
  const [first = "", second = "", third = ""] = parts;
  const base = isFence(children[0]?.children[0]) ? first : baseOf(first);
  // \mathrm{tg} comes letter by letter.
  if (/^(?:mi|mtext|mrow)$/.test(node.localName) && /^(?:\s*\p{L}{2,}|\s+\p{L})(?:\/\p{L}+)?\s*$/u.test(text) && children.every(item => item.getAttribute("mathvariant") === "normal")) return WORD + text + WORD;
  switch (node.localName) {
    case "mi": case "mn": case "mo": case "mtext":
      if (node.getAttribute("mathvariant") === "double-struck") return NUMBER_SETS[text] ?? text;
      if (text === "\u2061") return node.nextElementSibling ? " " : "";
      // Braces and lines under a formula are only drawings; an unknown command stands here as it was typed.
      return text.replace(/\\[A-Za-z]*|\u00A0/g, " ").replace(/[⏞⏟‾]/g, "").replace("⋅", "·");
    case "mspace": return " ";
    case "annotation": case "mphantom": return "";
    case "mfrac": return node.getAttribute("linethickness") === "0px" ? `C(${first}, ${second})` : `${OPEN}${bracketed(first)}/${bracketed(second)}${CLOSE}`;
    case "msup": return base + script(second, SUPERSCRIPT, "^");
    case "msub": case "munder": case "msubsup": case "munderover": return base + script(second, SUBSCRIPT, "_") + script(third, SUPERSCRIPT, "^");
    case "msqrt": return `${OPEN}√${bracketed(parts.join(""))}${CLOSE}`;
    case "mroot": return `${OPEN}${script(second, SUPERSCRIPT, "^")}√${bracketed(first)}${CLOSE}`;
    case "mover":
      if (/^[‾ˉ]$/.test(textOf(children[1]))) return first.replace(/[^\uF000-\uF002]/gu, "$&\u0305");
      if (node.getAttribute("accent") !== "true") return base + (second && `^(${second})`);
      // A vector between two points is read without brackets.
      return (/^\p{Lu}{2}$/u.test(first) ? first : base) + (ACCENTS[textOf(children[1])] ?? second);
    // A minus in the next cell of a matrix is not a subtraction.
    case "mtr": return parts.map((cell, i) => i && /^[−+]/.test(cell) ? `, ${cell}` : ` ${cell}`).join("").trim();
    case "mtable": return parts.join("; ");
  }
  return parts.join("");
}
/** Brackets where a neighbour would change the meaning: (√2)x, (a/b)², 2(³√x). A mixed number gets a space: 1 1/2. */
function settle(line: string): string {
  const next = line.replace(/\uF000([^\uF000\uF001]*)\uF001/g, (all: string, part: string, at: number) => {
    const before = line.slice(0, at);
    const followed = /^\s*[\p{L}\p{N}⁺⁻₊₋°′!'%^_(√[|\uF000\uF002]/u.test(line.slice(at + all.length));
    // Not before a letter x, but before a unit: a word, a Cyrillic letter or a percent sign.
    const mixed = !followed || /^\s*[\p{Script=Cyrillic}%\uF002]/u.test(line.slice(at + all.length));
    if (mixed && /\d$/.test(before) && /^\d+\/\d+$/.test(part)) return followed ? ` ${part} ` : ` ${part}`;
    const led = part.startsWith("√") ? /[⁰¹²³⁴-⁹ⁿ]\s*$/ : /[\p{L}\p{N}\p{M}⁺⁻₊₋°′!'%)\]}/÷:\uF001\uF002]\s*$/u;
    return followed || led.test(before) ? `(${part})` : part;
  });
  return next === line ? line.replace(/([\p{L}\p{N})])\uF002+(?=[\p{L}\d√])/gu, "$1 ").replace(/\uF002/g, "") : settle(next);
}
/** A formula as plain text, also one too complex for mathPlain. No LaTeX is left in it, even when KaTeX cannot read it. */
export function formulaText(latex: string): string {
  // A real minus: a line may be broken after a hyphen. A mixed number before a unit, 2 1/2 км, is not the product 2(1/2) км.
  const short = mathPlain(`$${latex.replace(/(\d)\s+(?=(?:\\left)?\()/g, "$1")}$`)?.replace(/-(?!\p{L}{2})/gu, "−")
    .replace(/(\d) \((\d+\/\d+)\)\s*(?=[\p{Script=Cyrillic}%])/gu, "$1 $2 ");
  if (short !== undefined) return short;
  const math = mathOf(latex);
  return (math ? settle(lineOf(math)) : latex.replace(/\\[A-Za-z]*|[{}]/g, " ")).replace(/\s+/g, " ").trim();
}
