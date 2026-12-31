import katex from "katex";
import { textRun, xmlText } from "./docx";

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

/** A formula Word can edit; LaTeX that KaTeX cannot read stays as it was typed. */
export function formulaRun(latex: string): string {
  const html = katex.renderToString(latex, { output: "mathml", throwOnError: false, trust: false, strict: "ignore" });
  const math = new DOMParser().parseFromString(html, "text/html").querySelector("math");
  return math ? `<m:oMath>${omml(math)}</m:oMath>` : textRun(`$${latex}$`);
}
