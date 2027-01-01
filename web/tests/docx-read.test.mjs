import test from "node:test";
import assert from "node:assert/strict";
import { parseXml } from "./docx-reader.mjs";
import { li, p, r, wordParts, zip } from "./docx-zip.mjs";
import { readDocx } from "../lib/docx-read.ts";
import { parsePastedQuestions } from "../lib/paste-questions.ts";
import { wordFile } from "../lib/word-file.ts";

// Node has no DOM. The e2e test reads a file with a browser's own DOMParser.
globalThis.DOMParser = class {
  parseFromString(xml, type) {
    try {
      const root = parseXml(xml);
      if (type !== "text/html") root.documentElement = root.children[0];
      return root;
    } catch { return parseXml("<parsererror/>"); }
  }
};

const names = { picture: "[рисунок]", formula: "[формула]" };
const read = (bytes) => readDocx(new Blob([bytes]), names);
const importBody = async (body, parts, options) => {
  const result = await read(zip(wordParts(body, parts), options));
  assert.ok(!("problem" in result), `problem: ${result.problem}`);
  return result;
};
const textOf = async (body, parts) => (await importBody(body, parts)).text;
const BOLD = "<w:b/>", YELLOW = `<w:highlight w:val="yellow"/>`, RED = `<w:color w:val="FF0000"/>`, LINE = `<w:u w:val="single"/>`;
const level = (i, format, text, start = 1) => `<w:lvl w:ilvl="${i}"><w:start w:val="${start}"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/></w:lvl>`;
const abstract = (id, ...levels) => `<w:abstractNum w:abstractNumId="${id}">${levels.join("")}</w:abstractNum>`;
const num = (id, abstractId, extra = "") => `<w:num w:numId="${id}"><w:abstractNumId w:val="${abstractId}"/>${extra}</w:num>`;
const restart = (i, start = 1) => `<w:lvlOverride w:ilvl="${i}"><w:startOverride w:val="${start}"/></w:lvlOverride>`;

test("stored, deflated and data-descriptor archives read the same, in UTF-8", async () => {
  const body = p("1. Қазақстанның астанасы &amp; &lt;елорда&gt;?") + p("A) Алматы") + p("B) Өскемен") + p("Жауап: A");
  const expected = "1. Қазақстанның астанасы & <елорда>?\nA) Алматы\nB) Өскемен\nЖауап: A";
  for (const options of [{}, { stored: true }, { descriptor: true }, { stored: true, descriptor: true }]) {
    assert.deepEqual(await importBody(body, {}, options), { text: expected, pictures: 0, formulas: 0 });
  }
  const parts = wordParts(body);
  assert.equal((await read(zip({ "word/document2.xml": parts["word/document.xml"] }))).text, expected, "the name Word Online gives");
});

test("the only option that stands out is the right one, even when the question is bold too", async () => {
  for (const look of [BOLD, `<w:b w:val="1"/>`, YELLOW, `<w:shd w:val="clear" w:color="auto" w:fill="92D050"/>`, LINE, RED]) {
    const text = await textOf(p(r("1. Астана?", look)) + p("A) Алматы") + p(r("B) ") + r("Аст", look) + r("ана", look)) + p("C) Шымкент"));
    assert.equal(text, "1. Астана?\nA) Алматы\n*B) Астана\nC) Шымкент", look);
  }
  // Labels do not count, and the same look of every option means nothing.
  assert.match(await textOf(p("1. Q?") + p(r("A) ", BOLD) + r("да", LINE)) + p(r("B) ", BOLD) + r("нет", LINE + RED))), /\nA\) да\n\*B\) нет/);
});

test("nothing is marked when it would be a guess", async () => {
  const same = (...looks) => p("1. Q?") + looks.map((look, i) => p(r("ABCD"[i] + ") ") + r(`ответ ${i}`, look))).join("");
  for (const body of [
    same("", "", ""), same(BOLD, BOLD, BOLD), same(BOLD, BOLD, ""), same(BOLD, "", RED), same(BOLD, BOLD, LINE, ""),
    same(`<w:b w:val="0"/>`, "", ""), same(`<w:color w:val="000000"/>`, "", ""), same(`<w:color w:val="333333"/>`, "", ""), same(`<w:u w:val="none"/>`, "", ""),
    same(`<w:highlight w:val="white"/>`, "", ""), same(`<w:shd w:val="clear" w:fill="FFFFFF"/>`, "", ""), same("<w:i/>", "", ""),
    // Only the letter, or one word of several.
    p("1. Q?") + p(r("A)", BOLD) + r(" да")) + p("B) нет"),
    p("1. Q?") + p(r("A) ") + r("не", BOLD) + r(" всегда так")) + p("B) нет"),
  ]) assert.doesNotMatch(await textOf(body), /\*/, body);
});

test("explicit marks and keys are left alone", async () => {
  const bold = p(r("A) ") + r("один", BOLD));
  assert.equal(await textOf(p("1. Q?") + bold + p("*B) два")), "1. Q?\nA) один\n*B) два");
  assert.equal(await textOf(p("1. Q?") + bold + p("B) два") + p("") + p("Ответ: B") + p("2. W?")), "1. Q?\nA) один\nB) два\nОтвет: B\n2. W?");
  assert.equal(await textOf(p("1. Q?") + bold + p("B) два +")), "1. Q?\nA) один\nB) два +");
});

test("looks come from styles too, and a link is not an answer", async () => {
  const styles = `<w:style w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>` +
    `<w:style w:styleId="a3"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>` +
    `<w:style w:styleId="Opt"><w:name w:val="Option"/><w:rPr><w:b/></w:rPr></w:style>`;
  const style = id => `<w:rStyle w:val="${id}"/>`;
  assert.match(await textOf(p("1. Q?") + p("A) да") + p(r("B) ") + r("нет", style("Strong"))), { styles }), /\*B\) нет/);
  assert.doesNotMatch(await textOf(p("1. Q?") + p("A) да") + p(`${r("B) ")}<w:hyperlink>${r("site.kz", style("a3"))}</w:hyperlink>`), { styles }), /\*/);
  const option = (text, props) => p(r(text, props), `<w:pStyle w:val="Opt"/>`);
  assert.doesNotMatch(await textOf(p("1. Q?") + option("A) да") + option("B) нет"), { styles }), /\*/);
  // Bold is switched off in one of the bold options, so only the other one is bold.
  assert.match(await textOf(p("1. Q?") + option("A) да", `<w:b w:val="false"/>`) + option("B) нет"), { styles }), /\*B\) нет/);
});

test("a style takes its looks and numbers from the styles it is based on", async () => {
  const style = (id, { based, text = "", props = "", type = "paragraph", normal = false }) =>
    `<w:style w:type="${type}"${normal ? ` w:default="1"` : ""} w:styleId="${id}"><w:name w:val="${id}"/>${based ? `<w:basedOn w:val="${based}"/>` : ""}<w:pPr>${props}</w:pPr><w:rPr>${text}</w:rPr></w:style>`;
  const of = (id, text) => p(text, id && `<w:pStyle w:val="${id}"/>`), char = (id, text) => p(r("A) ") + r(text, `<w:rStyle w:val="${id}"/>`)).replace("A) ", text === "да" ? "A) " : "B) ");
  const quiz = (a, b, c) => of(a, "1. Q?") + of(a, "A) да") + of(b, "B) нет") + of(c, "C) может");
  const bold = style("a", { text: BOLD }), child = style("a0", { based: "a" }), off = `<w:b w:val="0"/>`;
  // Everything is bold in Word, whichever way it is said.
  assert.doesNotMatch(await textOf(quiz("a", "a0", "a0"), { styles: bold + child }), /\*/);
  assert.doesNotMatch(await textOf(quiz("", "a", "a"), { styles: style("n", { text: BOLD, normal: true }) + bold }), /\*/);
  assert.doesNotMatch(await textOf(quiz("", "lost", "a"), { styles: style("n", { text: BOLD, normal: true }) + bold }), /\*/);
  const defaults = `<w:docDefaults><w:rPrDefault><w:rPr>${BOLD}</w:rPr></w:rPrDefault></w:docDefaults>`;
  assert.doesNotMatch(await textOf(quiz("", "a", "a0"), { styles: defaults + bold + child }), /\*/);
  // The closest style decides: only one option is left bold.
  assert.match(await textOf(quiz("plain", "a0", "plain"), { styles: bold + child + style("plain", { based: "a0", text: off }) }), /\n\*B\) нет\n/);
  assert.match(await textOf(quiz("", "a", ""), { styles: defaults + bold + style("n", { text: off, normal: true }) }), /\n\*B\) нет\n/);
  // Character styles, and a link by way of another style.
  const chars = style("s", { type: "character", text: BOLD }) + style("s1", { type: "character", based: "s" }) +
    style("Hyperlink", { type: "character", text: LINE }) + style("link", { type: "character", based: "Hyperlink" });
  assert.doesNotMatch(await textOf(p("1. Q?") + char("s", "да") + char("s1", "нет"), { styles: chars }), /\*/);
  assert.match(await textOf(p("1. Q?") + p("A) да") + char("s1", "нет"), { styles: chars }), /\*B\) нет/);
  assert.doesNotMatch(await textOf(p("1. Q?") + p("A) да") + char("link", "нет"), { styles: chars }), /\*/);
  // Styles in a circle still end.
  const circle = style("x", { based: "y", text: BOLD }) + style("y", { based: "x" }) + style("z", { based: "z" });
  assert.equal(await textOf(quiz("z", "x", "z"), { styles: circle }), "1. Q?\nA) да\n*B) нет\nC) может");
  const list = style("List", { props: `<w:numPr><w:numId w:val="1"/></w:numPr>` }) + style("List2", { based: "List" });
  const numbering = abstract(0, level(0, "decimal", "%1.")) + num(1, 0);
  assert.equal(await textOf(of("List", "Q?") + of("List2", "W?"), { styles: list, numbering }), "1. Q?\n2. W?");
});

test("grey letters and nearly white fills left from a website are not marks, real colours are", async () => {
  const quiz = look => textOf(p("1. Q?") + p("A) да") + p(r("B) ") + r("нет", look)) + p("C) может"));
  const colour = value => `<w:color w:val="${value}"/>`, fill = value => `<w:shd w:val="clear" w:color="auto" w:fill="${value}"/>`;
  for (const look of [...["595959", "555555", "666666", "5F6368", "202124", "333333", "808080", "FFFFFF"].map(colour), ...["F2F2F2", "F8F9FA", "FDFDFD", "ffffff"].map(fill)]) {
    assert.doesNotMatch(await quiz(look), /\*/, look);
  }
  for (const look of [...["FF0000", "C00000", "00B050", "0070C0", "002060", "7030A0", "800000"].map(colour), ...["FFFF00", "FFF2CC", "E2EFDA", "DEEAF6", "D9D9D9", "000000"].map(fill), YELLOW, `<w:highlight w:val="lightGray"/>`]) {
    assert.match(await quiz(look), /\n\*B\) нет\n/, look);
  }
});

test("automatic numbers and letters are written out, with starts and restarts", async () => {
  const numbering = abstract(0, level(0, "decimal", "%1."), level(1, "upperLetter", "%2)")) + abstract(1, level(0, "russianUpper", "%1)")) +
    abstract(2, level(0, "decimal", "%1)", 10)) + num(1, 0) + num(2, 1, restart(0)) + num(3, 1, restart(0)) + num(4, 2) + num(5, 0, restart(0, 7));
  assert.equal(await textOf(li("Первый?", 1) + li("да", 1, 1) + li(r("нет", BOLD), 1, 1) + li("Второй?", 1) + li(r("да", RED), 1, 1) + li("нет", 1, 1), { numbering }),
    "1. Первый?\nA) да\n*B) нет\n\n2. Второй?\n*A) да\nB) нет");
  assert.equal(await textOf(li("Q?", 4) + li("а", 2) + li("б", 2) + li("в", 2) + li("г", 2) + li("W?", 4) + li("а", 3) + li("б", 3), { numbering }),
    "10) Q?\nА) а\nБ) б\nВ) в\nГ) г\n\n11) W?\nА) а\nБ) б");
  assert.equal(await textOf(li("Q?", 1) + li("", 1) + li("W?", 1) + li("E?", 5) + li("R?", 5), { numbering }), "1. Q?\n\n3. W?\n7. E?\n8. R?");
  // A list that belongs to a style; number 0 switches it off.
  const styles = `<w:style w:styleId="List"><w:name w:val="List Number"/><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr></w:style>`;
  const styled = (text, props = "") => p(text, `<w:pStyle w:val="List"/>${props}`);
  assert.equal(await textOf(styled("Q?") + styled("пояснение", `<w:numPr><w:numId w:val="0"/></w:numPr>`) + styled("W?"), { numbering, styles }), "1. Q?\nпояснение\n2. W?");
});

test("several options in one line become lines; names and references stay", async () => {
  const tab = "<w:r><w:tab/></w:r>";
  assert.equal(await textOf(p("1. 2 + 3?") + p(`${r("A) 4")}${tab}${r("B) ")}${r("5", BOLD)}${tab}${r("C) 6")}`)), "1. 2 + 3?\nA) 4\n*B) 5\nC) 6");
  assert.equal(await textOf(p("1. Q?") + p("A) 5   B) 6") + p("C) 7 D) 8")), "1. Q?\nA) 5\nB) 6\nC) 7\nD) 8");
  assert.equal(await textOf(p("1. Q? А) 5 Б) 6 В) 7")), "1. Q?\nА) 5\nБ) 6\nВ) 7");
  assert.equal(await textOf(p(`${r("1. Q?")}<w:r><w:br/></w:r>${r("A) да")}<w:r><w:br/></w:r>${r("B) нет", BOLD)}`)), "1. Q?\nA) да\n*B) нет");
  for (const line of ["1. Поэма А. Блока и Б. Пастернака?", "2. На рис. а) и б) показаны", "A) роман А. Толстого"]) assert.equal(await textOf(p(line)), line);
});

test("table cells are read in order as lines", async () => {
  const row = (...cells) => `<w:tr>${cells.map(cell => `<w:tc><w:tcPr/>${p(cell)}</w:tc>`).join("")}</w:tr>`;
  assert.equal(await textOf(p("1. Q?") + `<w:tbl><w:tblPr/>${row("A) 1", r("B) 2", YELLOW))}${row("C) 3", "D) 4")}</w:tbl>`), "1. Q?\nA) 1\n*B) 2\nC) 3\nD) 4");
});

test("blank lines are put between questions, not inside them", async () => {
  const text = await textOf(p("Столица?") + p("") + p("A) Алматы") + p("") + p(r("B) Астана", BOLD)) + p("Река?") + p(r("A) Иртыш", BOLD)) + p("B) Каспий"));
  assert.equal(text, "Столица?\nA) Алматы\n*B) Астана\n\nРека?\n*A) Иртыш\nB) Каспий");
  assert.deepEqual(parsePastedQuestions(text, 50).questions.map(question => question.correct_answer), ["Астана", "Иртыш"]);
});

test("deleted text, field codes, headers and the second copy of a drawing are ignored", async () => {
  const field = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE \\* MERGEFORMAT</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r("7")}`;
  const numbering = abstract(0, level(0, "decimal", "%1.")) + num(1, 0);
  const deleted = `<w:p><w:pPr><w:numPr><w:numId w:val="1"/></w:numPr><w:rPr><w:del/></w:rPr></w:pPr><w:del><w:r><w:delText>старый</w:delText></w:r></w:del></w:p>`;
  const result = await importBody(deleted + li(`${r("Стр. ")}<w:del><w:r><w:delText>было</w:delText></w:r></w:del><w:ins>${r("стало ")}</w:ins>${field}`, 1) +
    p(`<w:r><mc:AlternateContent><mc:Choice><w:drawing/></mc:Choice><mc:Fallback><w:pict/></mc:Fallback></mc:AlternateContent></w:r>`), { numbering });
  assert.deepEqual(result, { text: "1. Стр. стало 7\n[рисунок]", pictures: 1, formulas: 0 });
});

test("powers and indices do not stick to the number", async () => {
  const up = `<w:vertAlign w:val="superscript"/>`, down = `<w:vertAlign w:val="subscript"/>`;
  assert.equal(await textOf(p(r("10") + r("2", up) + r(" + H") + r("2", down) + r("O, x") + r("ab", up) + r(", y") + r("k", down) + r(", 90") + r("о", up))), "10² + H₂O, x^(ab), y_k, 90°");
});

test("pictures and formulas are counted and their places are marked", async () => {
  const object = id => `<w:r><w:object><v:shape/><o:OLEObject ProgID="${id}"/></w:object></w:r>`;
  const result = await importBody(p(`${r("1. Найдите ")}<m:oMathPara><m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></m:oMathPara>`) +
    p(`${r("A) ")}<w:r><w:drawing><w:p>${r("надпись")}</w:p></w:drawing></w:r>`) + p(`${r("B) ")}${object("Equation.3")}`) + p(`${r("C) ")}${object("Excel.Sheet.12")}`) +
    p(`${r("D) ")}<w:r><w:sym w:font="Symbol" w:char="F061"/></w:r>`));
  assert.deepEqual(result, { text: "1. Найдите [формула]\nA) [рисунок]\nB) [формула]\nC) [рисунок]\nD) [формула]", pictures: 2, formulas: 3 });
});

test("files that cannot be read are named", async () => {
  const problem = async bytes => (await read(bytes)).problem;
  const good = zip(wordParts(p("1. Q?")));
  assert.equal(await problem(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array(600).fill(0)])), "old");
  assert.equal(await problem(Buffer.alloc(0)), "empty");
  assert.equal(await problem(zip(wordParts(p("") + p("<w:r><w:drawing/></w:r>")))), "empty");
  for (const bytes of [Buffer.from("%PDF-1.7"), Buffer.alloc(5000, "мусор"), good.subarray(0, good.length - 30), zip({ "xl/workbook.xml": "<x/>" }), zip({ "word/document.xml": "<w:document><w:body>" })]) {
    assert.equal(await problem(bytes), "type");
  }
  const damaged = Buffer.from(good);
  damaged.fill(0xff, good.indexOf("word/document.xml") + 23, good.indexOf("word/document.xml") + 60);
  assert.equal(await problem(damaged), "type");
});

test("the file, the unpacked text and the questions have limits", async () => {
  assert.equal((await read(Buffer.alloc(10_000_001))).problem, "size");
  const bomb = zip({ "word/document.xml": Buffer.alloc(60_000_000, " ") });
  assert.ok(bomb.length < 100_000);
  assert.equal((await read(bomb)).problem, "size");
  assert.equal((await read(zip(wordParts(p("a".repeat(100_001)))))).problem, "size");
  const started = performance.now();
  for (const line of ["A) ", " ", "ответ ", "\t* ", "а"]) await read(zip(wordParts(p(line.repeat(99_000 / line.length)) + p("B) 1"))));
  assert.ok(performance.now() - started < 5000);
});

test("thousands of options in a row do not freeze the page", async () => {
  const started = performance.now();
  const text = await textOf(p("1. Q?") + p(r("B) ") + r("x", BOLD)) + p("B) x").repeat(23_000));
  assert.doesNotMatch(text, /\*/);
  parsePastedQuestions(text, 50);
  // One long option with every letter in its own colour.
  const colours = Array.from({ length: 30_000 }, (_, i) => r("x", `<w:color w:val="${(0xff0000 + i).toString(16)}"/>`)).join("");
  await textOf(p("1. Q?") + p(r("A) ") + colours) + p("B) y"));
  assert.ok(performance.now() - started < 4000, `${performance.now() - started} ms`);
});

test("a browser that cannot unpack is told so", async () => {
  const original = globalThis.DecompressionStream;
  try {
    for (const missing of [undefined, class { constructor() { throw new TypeError("Unsupported compression format"); } }]) {
      globalThis.DecompressionStream = missing;
      assert.equal((await read(zip(wordParts(p("1. Q?"))))).problem, "browser");
    }
  } finally { globalThis.DecompressionStream = original; }
});

test("a test downloaded from the site comes back: questions, options and both variants", async () => {
  const question = (text, options) => ({ id: text, type: "multiple_choice", question: text, options, correct_answer: options[0], explanation: "", skill_tag: "" });
  const variant = { title: "", instructions: "Выберите ответ.", questions: [question("Столица?", ["Астана", "Алматы"]), question("Река?", ["Иртыш", "Каспий"])] };
  const file = wordFile("Повторение", [{ name: "Variant A", variant, answers: null }, { name: "Variant B", variant, answers: null }], "ru");
  const { text } = await readDocx(file, names);
  const blocks = parsePastedQuestions(text, 50).skipped.filter(({ problem }) => problem === "correct_answers_missing").map(block => block.text.trim());
  assert.deepEqual(blocks, Array(2).fill(["1. Столица?\nА) Астана\nБ) Алматы", "2. Река?\nА) Иртыш\nБ) Каспий"]).flat());
  // The teacher only has to name the answers.
  assert.equal(parsePastedQuestions(text.replace(/^А\)/gm, "*А)"), 50).questions.length, 4);
});
