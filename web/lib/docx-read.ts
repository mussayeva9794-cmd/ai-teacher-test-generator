import { ALPHABETS, ANSWER_INSIDE, MAX_PASTE_LENGTH, OPTION, fold } from "./paste-questions";
import { SUBSCRIPT, SUPERSCRIPT } from "./math-parts";

// A ready test in a .docx as the text that lib/paste-questions.ts reads. Runs in the browser, nothing is sent.

const MAX_FILE = 10_000_000;
const MAX_XML = 15_000_000; // a small file may unpack into gigabytes
const PROBLEMS = ["size", "old", "type", "empty", "browser"] as const;
/** `looks[i]` is how the character `text[i]` stands out: bold, a colour and so on. */
type Line = { text: string; looks: string[][] };

const fail = (problem: typeof PROBLEMS[number]): never => { throw new Error(problem); };
const inflater = () => { try { return new DecompressionStream("deflate-raw"); } catch { return fail("browser"); } };

/** The root of one XML file in the ZIP archive. */
async function unpack(bytes: Uint8Array<ArrayBuffer>, path: RegExp): Promise<Element | undefined> {
  const view = new DataView(bytes.buffer);
  const two = (at: number) => view.getUint16(at, true), four = (at: number) => view.getUint32(at, true);
  let end = bytes.length - 22;
  while (four(end) !== 0x06054b50) end -= 1; // throws when there is no archive
  for (let at = four(end + 16); four(at) === 0x02014b50; at += 46 + two(at + 28) + two(at + 30) + two(at + 32)) {
    if (!path.test(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + two(at + 28))))) continue;
    // The size is taken from this record: the one before the data may not know it.
    const local = four(at + 42), start = local + 30 + two(local + 26) + two(local + 28);
    const data = new Blob([bytes.subarray(start, start + four(at + 20))]).stream();
    const reader = (two(at + 10) ? data.pipeThrough(inflater()) : data).pipeThrough(new TextDecoderStream()).getReader();
    let xml = "";
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      xml += part.value;
      if (xml.length > MAX_XML) { void reader.cancel(); fail("size"); }
    }
    const parsed = new DOMParser().parseFromString(xml, "application/xml");
    return parsed.querySelector("parsererror") ? fail("type") : parsed.documentElement;
  }
}

type Node = Element | undefined;
/** The element inside `node` down the path of names. */
const child = (node: Node, ...path: string[]) =>
  path.reduce<Node>((parent, name) => [...parent?.children ?? []].find(item => item.tagName === name), node);
const attr = (node: Node, name = "w:val") => node?.getAttribute(name) ?? undefined;
const byId = (root: Node, name: string, id: string) =>
  new Map([...root?.children ?? []].filter(node => node.tagName === name).map(node => [attr(node, id), node]));

const LETTERS: Record<string, string> = { upperLetter: "ABCDEFGH", lowerLetter: "abcdefgh", russianUpper: "АБВГДЕЖЗ", russianLower: "абвгдежз" };

/** Word keeps automatic numbers out of the text: this gives "1. " or "A) " for the next paragraph of a list. */
function numbering(root: Node) {
  const lists = byId(root, "w:num", "w:numId"), formats = byId(root, "w:abstractNum", "w:abstractNumId");
  const counters = new Map<string | undefined, number[]>(), restarted = new Set<Element>();
  return (props: Node): string => {
    const list = lists.get(attr(child(props, "w:numId"))), id = attr(child(list, "w:abstractNumId"));
    const level = attr(child(props, "w:ilvl")) ?? "0";
    const ofLevel = (node: Element) => attr(node, "w:ilvl") === level;
    const override = [...list?.children ?? []].find(ofLevel), restart = child(override, "w:startOverride");
    const format = child(override, "w:lvl") ?? [...formats.get(id)?.children ?? []].find(ofLevel);
    if (!format) return "";
    // Lists of one format count on together, except where a list has its own start.
    const counts = counters.get(id) ?? [], first = Number(attr(restart ?? child(format, "w:start")) ?? 1);
    const count = restart && !restarted.has(restart) ? first : (counts[+level] ?? first - 1) + 1;
    if (restart) restarted.add(restart);
    counters.set(id, [...counts.slice(0, +level), count]);
    const kind = attr(child(format, "w:numFmt")) ?? "decimal";
    const sign = kind === "decimal" ? count : LETTERS[kind]?.[count - 1];
    return sign ? `${sign}${attr(child(format, "w:lvlText"))?.includes(")") ? ")" : "."} ` : "";
  };
}

const LOOKS = ["w:b", "w:highlight", "w:shd", "w:u", "w:color"];
/** Switched off, or as usual on a page. Grey letters and nearly white fills come with text copied from websites. */
function isPlain(name: string, value: string): boolean {
  if (!/^[\da-f]{6}$/i.test(value)) return /^(?:0|false|off|none|auto|white|black)$/i.test(value);
  const channels = value.match(/../g)!.map(hex => parseInt(hex, 16)), lowest = Math.min(...channels);
  return name === "w:shd" ? lowest >= 0xe8 : Math.max(...channels) - lowest <= 0x20;
}

/** The looks changed by properties, the closest to the text last. */
const restyle = (looks: string[], ...props: Node[]) => props.flatMap(node => [...node?.children ?? []]).reduce((found, node) => {
  if (!LOOKS.includes(node.tagName)) return found;
  const bold = node.tagName === "w:b";
  const value = attr(node, node.tagName === "w:shd" ? "w:fill" : "w:val") ?? (bold ? "on" : "none");
  const others = found.filter(look => !look.startsWith(`${node.tagName} `));
  return isPlain(node.tagName, value) ? others : [...others, `${node.tagName} ${bold ? "on" : value}`];
}, looks);

// These stand in the text for what cannot be imported.
const PICTURE = "\uE000", FORMULA = "\uE001";
const SIGNS: Record<string, string> = {
  "w:tab": "\t", "w:br": "\n", "w:cr": "\n", "w:noBreakHyphen": "-",
  "w:drawing": PICTURE, "w:pict": PICTURE, "m:oMath": FORMULA, "w:sym": FORMULA,
};
// Deleted text, the second copy of a drawing for old programs, and properties.
const SKIPPED = ["w:del", "w:moveFrom", "mc:Fallback", "w:pPr", "w:rPr"];

/** Every line of the document in order, table cells too. */
function documentLines(body: Element, styleRoot: Node, nextNumber: ReturnType<typeof numbering>): Line[] {
  const lines: Line[] = [], styles = byId(styleRoot, "w:style", "w:styleId");
  const isNormal = (style: Element) => attr(style, "w:type") === "paragraph" && /^(?:1|true)$/.test(attr(style, "w:default") ?? "");
  const normal = attr([...styles.values()].find(isNormal), "w:styleId");
  // A style after all it is based on; the depth ends a circle.
  const family = (id: string | undefined, depth = 0): Element[] => {
    const style = styles.get(id);
    return style && depth < 50 ? [...family(attr(child(style, "w:basedOn")), depth + 1), style] : [];
  };
  const textProps = (style: Element) => child(style, "w:rPr");
  let total = 0;
  function paragraph(node: Element) {
    const props = child(node, "w:pPr"), id = attr(child(props, "w:pStyle"));
    const chain = family(styles.has(id) ? id : normal);
    const line: Line = { text: "", looks: [] };
    const put = (text: string, looks: string[]) => {
      if ((total += text.length) > MAX_PASTE_LENGTH) fail("size");
      line.text += text;
      for (let i = 0; i < text.length; i += 1) line.looks.push(looks);
    };
    const read = (parent: Element, looks: string[], raised?: string) => [...parent.children].forEach(item => {
      if (SKIPPED.includes(item.tagName)) return;
      if (item.tagName === "w:t") put(raise(item.textContent ?? "", raised), looks);
      else if (SIGNS[item.tagName]) put(SIGNS[item.tagName], looks);
      else if (item.tagName === "w:object") put(/^Equation/.test(attr(child(item, "o:OLEObject"), "ProgID") ?? "") ? FORMULA : PICTURE, looks);
      else if (item.tagName === "w:instrText") put(/^\s*EQ\s/i.test(item.textContent ?? "") ? FORMULA : "", looks);
      else if (item.tagName === "w:r") {
        const own = child(item, "w:rPr"), named = family(attr(child(own, "w:rStyle")));
        // A link is blue and underlined by itself.
        const link = named.some(style => /hyperlink$/i.test(attr(child(style, "w:name")) ?? ""));
        read(item, restyle(looks, ...(link ? [] : named.map(textProps)), own), attr(child(own, "w:vertAlign")));
      } else read(item, looks, raised);
    });
    read(node, restyle([], child(styleRoot, "w:docDefaults", "w:rPrDefault", "w:rPr"), ...chain.map(textProps), props));
    if (!line.text.trim() && child(props, "w:rPr", "w:del")) return;
    // An empty paragraph of a list takes a number in Word too.
    const number = nextNumber(child(props, "w:numPr") ?? chain.map(style => child(style, "w:pPr", "w:numPr")).filter(Boolean).at(-1));
    if (child(props, "w:pageBreakBefore")) lines.push({ text: "", looks: [] });
    if (line.text.trim()) { line.text = number + line.text; line.looks.unshift(...[...number].map(() => [])); }
    for (const { 0: part, index } of line.text.matchAll(/^.*$/gm)) lines.push(...splitOptions(cut(line, index, index + part.length)));
  }
  const walk = (parent: Element) => [...parent.children].forEach(node => {
    if (node.tagName === "w:p") paragraph(node);
    else if (!SKIPPED.includes(node.tagName)) walk(node);
  });
  walk(body);
  return lines;
}

/** 10 with a raised 2 is 10², not 102; what has no small signs is written as x^(ab). A raised "o" is a degree. */
function raise(text: string, place?: string): string {
  const signs = place === "superscript" ? SUPERSCRIPT : place === "subscript" ? SUBSCRIPT : null;
  if (!signs) return text;
  if (signs === SUPERSCRIPT && /^[oо]$/i.test(text)) return "°";
  return text.replace(/\S+/g, part => [...part].every(sign => signs[sign]) ? [...part].map(sign => signs[sign]).join("")
    : `${signs === SUPERSCRIPT ? "^" : "_"}${part.length > 1 ? `(${part})` : part}`);
}

/** A part of the line without the spaces around it. */
function cut({ text, looks }: Line, from: number, to?: number): Line {
  const part = text.slice(from, to), start = from + part.length - part.trimStart().length;
  return { text: part.trim(), looks: looks.slice(start, start + part.trim().length) };
}

/** "A) 5   B) 6   C) 7" as three lines, also right after a question. */
function splitOptions(line: Line): Line[] {
  const starts: number[] = [];
  let labels = "", clear = false;
  for (const { 0: label, 1: letter, index } of line.text.matchAll(/(?<!\S)[*+]?([A-HА-ЗСНӘҒ])\s?[).]/giu)) {
    const wide = /\t|\s\s/.test(line.text.slice(Math.max(0, index - 2), index));
    const next = labels + fold(letter);
    // A line may begin with any option; "А. Блок" in the middle of a text is a name.
    if (index && (!ALPHABETS.some(letters => starts[0] === 0 ? letters.includes(next) : letters.startsWith(next)) || !(wide || label.endsWith(")")))) continue;
    clear ||= wide || !index;
    starts.push(index); labels = next;
  }
  // "на рис. а) и б)" is a part of the question.
  if (!clear && starts.length < 3) return [line];
  return [...new Set([0, ...starts])].map((start, i, all) => cut(line, start, all[i + 1]));
}

/** The only option that looks different while all the others look the same. */
function standsOut(options: Line[]): Line | undefined {
  if (options.length > ALPHABETS[0].length) return undefined; // not a question: there are no more letters
  const looks = options.map(({ text, looks: all }) => {
    const start = text.length - OPTION.exec(text)![4].length;
    const own = all.filter((_, i) => i >= start && text[i].trim());
    const counts = new Map<string, number>();
    for (const look of own.flat()) counts.set(look, (counts.get(look) ?? 0) + 1);
    return [...counts.keys()].filter(look => counts.get(look)! * 2 > own.length).sort();
  });
  const found = options.filter((_, i) => {
    const others = looks.filter((__, n) => n !== i);
    return new Set(others.map(String)).size === 1 && looks[i].some(look => !others[0].includes(look));
  });
  return found.length === 1 ? found[0] : undefined;
}

/** The lines with the right options marked and blank lines only between questions. */
function questionLines(lines: Line[]): string[] {
  const label = (line?: Line) => OPTION.exec(line?.text ?? "")?.[2] ?? "";
  const startsList = (line?: Line) => /^[AА]$/i.test(label(line));
  const result: string[] = [];
  for (let i = 0; i < lines.length;) {
    const options: Line[] = [];
    while (lines[i] && (label(lines[i]) ? !options.length || !startsList(lines[i]) : options.length && !lines[i].text)) {
      if (lines[i].text) options.push(lines[i]);
      i += 1;
    }
    if (!options.length) { result.push(lines[i].text); i += 1; continue; }
    while (result.at(-1) === "") result.pop();
    const answered = ANSWER_INSIDE.test(lines[i]?.text ?? "");
    const right = answered || options.some(({ text }) => /^[*+]|\*$|\s\+$/.test(text)) ? undefined : standsOut(options);
    result.push(...options.map(option => option === right ? `*${option.text}` : option.text));
    // A line right above the next options is a question, even without a number.
    if (!answered && (!lines[i - 1].text || startsList(lines[i + 1]))) result.push("");
  }
  return result;
}

/** Reads a .docx; `names` are written in place of pictures and formulas. */
export async function readDocx(file: Blob, names: { picture: string; formula: string }) {
  try {
    if (file.size > MAX_FILE) fail("size");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!bytes.length) fail("empty");
    // The signature of .doc; Word also wraps a file with a password in it.
    if ([0xd0, 0xcf, 0x11, 0xe0].every((byte, i) => bytes[i] === byte)) fail("old");
    const body = child(await unpack(bytes, /^word\/document\d*\.xml$/), "w:body") ?? fail("type");
    const styles = await unpack(bytes, /^word\/styles\d*\.xml$/);
    const numbers = await unpack(bytes, /^word\/numbering\d*\.xml$/);
    const text = questionLines(documentLines(body, styles, numbering(numbers))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!text.replace(/[\uE000\uE001\s]/g, "")) fail("empty");
    return {
      text: text.replaceAll(PICTURE, names.picture).replaceAll(FORMULA, names.formula),
      pictures: text.split(PICTURE).length - 1, formulas: text.split(FORMULA).length - 1,
    };
  } catch (cause) {
    // Anything unexpected comes from a broken file.
    return { problem: PROBLEMS.find(problem => cause instanceof Error && cause.message === problem) ?? "type" };
  }
}
