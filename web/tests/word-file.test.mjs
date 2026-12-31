import test from "node:test";
import assert from "node:assert/strict";
import { paragraphs, parseXml, readZip } from "./docx-reader.mjs";
import { docx, paragraph, textRun, xmlText } from "../lib/docx.ts";
import { formulaRun } from "../lib/docx-math.ts";
import { wordFile, wordFileName } from "../lib/word-file.ts";
import { matchChoices, scrambledItems } from "../lib/print-sheet.ts";

// Node has no DOM. The e2e test runs the same conversion with a browser's own DOMParser.
globalThis.DOMParser ??= class { parseFromString(html) { return parseXml(html); } };

const q = (type, question, extra = {}) => ({ id: `id-${type}`, type, question, correct_answer: "", explanation: "SECRET-explanation", skill_tag: "", ...extra });
const variant = (questions, extra = {}) => ({ title: "", instructions: "", questions, ...extra });
const read = async blob => readZip(await blob.arrayBuffer());
async function build(questions, { answers = null, locale = "ru", title = "Тест", ...extra } = {}) {
  const files = await read(wordFile(title, [{ name: "Variant A", variant: variant(questions, extra), answers }], locale));
  return { xml: files["word/document.xml"], texts: paragraphs(files["word/document.xml"]) };
}
const after = (texts, start) => texts.slice(texts.findIndex(text => text.startsWith(start)) + 1);
const lineCount = xml => parseXml(xml).all("w:pStyle").filter(node => node.getAttribute("w:val") === "WritingLine").length;

test("the file is a valid ZIP with every part a Word document needs", async () => {
  const blob = docx(paragraph(textRun("Сәлем, әлем")), "kk-KZ");
  assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const files = await read(blob);
  assert.deepEqual(Object.keys(files), ["[Content_Types].xml", "_rels/.rels", "word/_rels/document.xml.rels", "word/document.xml", "word/styles.xml", "word/settings.xml"]);
  for (const xml of Object.values(files)) parseXml(xml);
  for (const part of parseXml(files["[Content_Types].xml"]).all("Override")) assert.ok(files[part.getAttribute("PartName").slice(1)]);
  for (const link of parseXml(files["word/_rels/document.xml.rels"]).all("Relationship")) assert.ok(files[`word/${link.getAttribute("Target")}`]);
  const page = parseXml(files["word/document.xml"]).querySelector("w:pgSz");
  assert.deepEqual([page.getAttribute("w:w"), page.getAttribute("w:h")], ["11906", "16838"]);
  assert.match(files["word/styles.xml"], /w:lang w:val="kk-KZ"/);
  assert.deepEqual(paragraphs(files["word/document.xml"]), ["Сәлем, әлем"]);
});

test("every style used in a document is defined", async () => {
  const files = await read(wordFile("Т", [{ name: "Variant A", answers: ["1"], variant: variant([q("true_false", "?", { options: ["Да", "Нет"] }), q("short_answer", "?")], { instructions: "И" }) }], "ru"));
  const defined = parseXml(files["word/styles.xml"]).all("w:style").map(node => node.getAttribute("w:styleId"));
  for (const used of parseXml(files["word/document.xml"]).all("w:pStyle")) assert.ok(defined.includes(used.getAttribute("w:val")), used.getAttribute("w:val"));
});

test("markup is escaped, forbidden characters are dropped, Kazakh letters stay", async () => {
  assert.equal(xmlText(`a<b>&"c"\u0000\u0008\u000B\u001F\uFFFE\uFFFF`), "a&lt;b&gt;&amp;&quot;c&quot;");
  const kazakh = "ӘәҒғҚқҢңӨөҰұҮүҺһІі";
  const nasty = `${kazakh} <w:p> & "]]>" \u0001\u000Cend 😀`;
  const { xml, texts } = await build([q("multiple_choice", nasty, { options: [nasty, "a\nb"] })], { title: nasty, instructions: nasty });
  assert.equal(texts.filter(text => text.includes(`${kazakh} <w:p> & "]]>" end 😀`)).length, 4);
  // Line breaks inside a text become Word line breaks.
  assert.match(xml, /a<\/w:t><w:br\/><w:t xml:space="preserve">b/);
  // Half of an emoji cannot be written in UTF-8; the file must still open.
  const files = await read(docx(paragraph(textRun("x\uD83D")), "ru-RU"));
  assert.match(files["word/document.xml"], />x\uFFFD</);
});

test("the sheet starts like the printed page", async () => {
  const { texts } = await build([q("short_answer", "Почему?")], { title: "Дроби", instructions: "Отвечайте сами." });
  assert.deepEqual(texts.slice(0, 2), ["Вариант A", "Дроби"]);
  assert.match(texts[2], /^Фамилия, имя: _{20,}$/);
  assert.match(texts[3], /^Класс: _{20,}$/);
  assert.match(texts[4], /^Дата: _{20,}$/);
  assert.deepEqual(texts.slice(5, 7), ["Отвечайте сами.", "1. Почему?"]);
  assert.equal((await build([q("short_answer", "?")], { locale: "kk" })).texts[0], "A нұсқасы");
});

test("choice, true/false and ordering questions", async () => {
  const ordering = q("ordering", "Порядок", { items: ["раз", "два", "три"] });
  const { texts } = await build([
    q("multiple_choice", "Один", { options: ["x", "y"] }), q("multiple_select", "Много", { options: ["p", "r"] }),
    q("true_false", "Верно?", { options: ["Верно", "Неверно"] }), ordering,
  ]);
  assert.deepEqual(after(texts, "1. Один").slice(0, 3), ["А) x", "Б) y", "2. Много"]);
  assert.deepEqual(after(texts, "2. Много").slice(0, 3), ["Обведите все правильные ответы.", "А) p", "Б) r"]);
  assert.equal(after(texts, "3. Верно?")[0], "Обведите ответ.");
  assert.match(after(texts, "3. Верно?")[1], /^Верно\s{5,}Неверно$/);
  const order = scrambledItems(ordering);
  assert.notDeepEqual(order, ordering.items);
  assert.deepEqual(after(texts, "4. Порядок"), ["Пронумеруйте в правильном порядке.", ...order.map(item => `____ ${item}`)]);
});

test("matching is a table with the right side in the printed order", async () => {
  const matching = q("matching", "Пары", { pairs: [{ left: "Франция", right: "Париж" }, { left: "Казахстан", right: "Астана" }] });
  assert.deepEqual(matchChoices(matching), ["Астана", "Париж"]);
  const { xml } = await build([matching]);
  const rows = parseXml(xml).all("w:tr").map(row => row.all("w:tc").map(cell => cell.textContent));
  assert.deepEqual(rows, [["1. Франция ______", "А) Астана"], ["2. Казахстан ______", "Б) Париж"]]);
  // Word needs a paragraph after a table that ends the document.
  assert.match(xml, /<\/w:tbl><w:p>.*<\/w:p><w:sectPr>/);
});

test("written answers get lines, units, the text to copy and essay criteria", async () => {
  const lines = async question => lineCount((await build([question])).xml);
  assert.equal(await lines(q("short_answer", "?")), 2);
  assert.equal(await lines(q("problem", "?")), 3);
  assert.equal(await lines(q("dictation", "?")), 12);
  assert.equal(await lines(q("essay", "?")), 18);
  assert.equal(await lines(q("multiple_choice", "?", { options: ["1", "2"] })), 0);
  // Neighbouring lines differ, or Word would join them into one.
  const colours = parseXml((await build([q("short_answer", "?")])).xml).all("w:bottom").map(node => node.getAttribute("w:color"));
  assert.notEqual(colours[0], colours[1]);
  assert.match((await build([q("problem", "?", { unit: "км" })])).texts.at(-1), /км/);
  assert.equal(after((await build([q("dictation", "Спишите", { dictation_mode: "copy", correct_answer: "Мама мыла раму." })])).texts, "1.")[0], "Мама мыла раму.");
  const essay = await build([q("essay", "Тема", { criteria: [{ name: "Содержание", points: 5 }, { name: "Грамотность", points: 1 }] })]);
  assert.equal(after(essay.texts, "1.")[0], "Содержание (5 баллов) · Грамотность (1 балл)");
});

test("without the key nothing of the answers is in any part of the file", async () => {
  const secret = "SECRET-answer";
  const questions = [
    q("multiple_choice", "1", { options: ["a", "b"], correct_answer: secret }), q("multiple_select", "2", { options: ["a", "b"], correct_answers: [secret] }),
    q("true_false", "3", { options: ["a", "b"], correct_answer: secret }), q("short_answer", "4", { correct_answer: secret }),
    q("problem", "5", { correct_answer: secret, formula: secret }), q("dictation", "6", { correct_answer: secret, dictation_mode: "text" }),
    q("essay", "7", { correct_answer: secret }), q("ordering", "8", { items: ["a", "b"], correct_answer: secret }), q("matching", "9", { pairs: [{ left: "l", right: "r" }], correct_answer: secret }),
  ];
  const assessment = { kind: "sor", rows: [{ task: 1, criterion: "SECRET-criterion", descriptor: "SECRET-descriptor", points: 1 }] };
  const make = answers => wordFile("Т", [{ name: "Variant A", variant: variant(questions, { assessment, source_text: "SECRET-source" }), answers }], "ru");
  const student = Object.values(await read(make(null))).join("");
  assert.ok(!student.includes("SECRET") && !student.includes("Ответы"));
  const teacher = Object.values(await read(make(questions.map(() => secret)))).join("");
  assert.equal(teacher.split(secret).length - 1, questions.length);
  assert.ok(teacher.includes("SECRET-criterion") && !teacher.includes("SECRET-source") && !teacher.includes("SECRET-explanation"));
});

test("each variant and the key start on a new page; the key has the rubric without rows of deleted tasks", async () => {
  const assessment = { kind: "sor", rows: [{ task: 1, criterion: "Складывает", descriptor: "Находит сумму", points: 2 }, { task: 9, criterion: "Удалено", descriptor: "", points: 5 }] };
  const sheet = (name, answer) => ({ name, variant: variant([q("short_answer", "1+1?", { bloom_level: "application" })], { assessment }), answers: [answer] });
  const files = await read(wordFile("Сумма", [sheet("Variant A", "два"), sheet("Variant B", "2")], "ru"));
  const all = parseXml(files["word/document.xml"]).all("w:p");
  assert.deepEqual(all.filter(p => p.all("w:pageBreakBefore").length).map(p => p.textContent), ["Вариант B", "Ответы: Сумма"]);
  const texts = all.map(p => p.textContent);
  const key = after(texts, "Ответы: Сумма");
  assert.deepEqual(key.slice(0, 2), ["Ответы — Вариант A", "1. два"]);
  assert.ok(key.includes("Ответы — Вариант B") && key.includes("1. 2"));
  assert.equal(key.filter(text => text === "Складывает").length, 2);
  assert.ok(key.includes("Применение") && key.includes("Всего баллов: 2") && !key.includes("Удалено"));
});

test("formulas become Word formulas", () => {
  const convert = latex => {
    const xml = formulaRun(latex);
    parseXml(xml);
    assert.match(xml, /^<m:oMath>.*<\/m:oMath>$/s, latex);
    return xml;
  };
  // Structure only: run properties and text wrappers are cut away.
  const shape = latex => convert(latex).replace(/<m:rPr>.*?<\/m:rPr>|<w:rPr>.*?<\/w:rPr>|<\/?m:(r|t|oMath)( [^>]*)?>/g, "").replaceAll("m:", "");
  assert.equal(shape("\\frac{1}{2}"), "<f><num>1</num><den>2</den></f>");
  assert.equal(shape("x^2"), "<sSup><e>x</e><sup>2</sup></sSup>");
  assert.equal(shape("x_1"), "<sSub><e>x</e><sub>1</sub></sSub>");
  assert.equal(shape("x_1^2"), "<sSubSup><e>x</e><sub>1</sub><sup>2</sup></sSubSup>");
  assert.equal(shape("\\sqrt{x+1}"), `<rad><radPr><degHide val="1"/></radPr><deg/><e>x+1</e></rad>`);
  assert.equal(shape("\\sqrt[3]{x}"), "<rad><deg>3</deg><e>x</e></rad>");
  assert.equal(shape("\\binom{n}{k}"), `<d><dPr><begChr val="("/><endChr val=")"/></dPr><e><f><fPr><type val="noBar"/></fPr><num>n</num><den>k</den></f></e></d>`);
  assert.match(shape("\\left|x\\right|"), /begChr val="\|"\/><endChr val="\|"/);
  assert.equal(shape("\\overrightarrow{AB}"), `<acc><accPr><chr val="\u20D7"/></accPr><e>AB</e></acc>`);
  assert.equal(shape("\\overline{AB}"), `<bar><barPr><pos val="top"/></barPr><e>AB</e></bar>`);
  assert.equal(shape("\\underline{x}"), `<bar><barPr><pos val="bot"/></barPr><e>x</e></bar>`);
  assert.equal(shape("\\displaystyle\\sum_{i=1}^{n}"), "<limUpp><e><limLow><e>∑</e><lim>i=1</lim></limLow></e><lim>n</lim></limUpp>");
  assert.equal(shape("\\displaystyle\\lim_{x\\to0}"), "<limLow><e>lim</e><lim>x→0</lim></limLow>");
  assert.match(shape("\\begin{cases}x=1\\\\y=2\\end{cases}"), /^<d><dPr><begChr val="{"\/><endChr val=""\/><\/dPr><e><m>.*<mr><e>x=1<\/e><\/mr><mr><e>y=2<\/e><\/mr><\/m><\/e><\/d>$/);
  assert.equal(shape("{}_1^2H"), "<sSubSup><e>\u200B</e><sub>1</sub><sup>2</sup></sSubSup>H");
  for (const space of ["\\quad ", "\\qquad ", "\\enspace ", "\\\\"]) assert.match(shape(`x=1${space}x=2`), /^x=1\u2003+x=2$/, space);
  // LibreOffice ignores a space in an ordinary math run; only plain text keeps it.
  for (const space of ["\\quad ", "\\enspace ", "\\\\"]) assert.match(convert(`x${space}y`), /<m:r><m:rPr><m:nor\/><\/m:rPr><w:rPr>[^\u2003]*<\/w:rPr><m:t xml:space="preserve">\u2003<\/m:t><\/m:r>/, space);
  assert.equal(shape("a\\kern-1em b"), "ab");
  assert.equal(shape("\\phantom{9}5"), "5");
  assert.equal(shape("\\cancel{x}a<b"), "xa&lt;b");
  for (const bracket of ["[", "|"]) assert.ok(convert("x\\in[0;1), |x|, (").includes(`<m:nor/></m:rPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${bracket}<`));
  assert.match(convert("x"), /m:sty m:val="i"/);
  assert.match(convert("\\sin x"), /m:nor\/><\/m:rPr>.*>sin</);
  assert.equal(shape("\\sin x"), "sin\u2009x");
  assert.equal(shape("\\log_2 8"), "<sSub><e>log</e><sub>2</sub></sSub>8");
  assert.equal(shape("|x|\\in\\mathbb{R}"), "|x|∈ℝ");
  assert.equal(shape("\\text{если } x"), "если\u00A0x");
});

test("LaTeX that cannot be read stays as text and money is not a formula", async () => {
  assert.equal(formulaRun("\\frac{"), textRun("$\\frac{$"));
  const blanks = ["$5 ___ $6", "$___$ и $_ $", "$5 {^ $6"];
  const kept = (await build([q("multiple_choice", "Цена $\\frac{$", { options: blanks })])).texts;
  assert.deepEqual(after(kept, "1. Цена $\\frac{$"), blanks.map((text, i) => `${"АБВ"[i]}) ${text}`));
  assert.match((await build([q("multiple_choice", "?", { options: ["$x_1$ и $x_{12}$"] })])).xml, /<m:sSub>.*<m:sSub>/);
  const { xml, texts } = await build([q("multiple_choice", "Найдите $x^2$ при $x$", { options: ["от $5 до $10", "$\\frac{1}{2}$"] })], { answers: ["А) от $5 до $10"] });
  assert.ok(texts.includes("1. Найдите x2 при x") && texts.includes("А) от $5 до $10") && texts.includes("Б) 12") && texts.includes("1. А) от $5 до $10"));
  assert.equal(xml.split("<m:oMath>").length - 1, 3);
});

test("the file is named after the test", () => {
  assert.equal(wordFileName("Қазақ тілі: 5-сынып"), "Қазақ тілі 5-сынып.docx");
  assert.equal(wordFileName(` a/b\\c?*"<>|\u0000\n\u202Ed. `), "a b c d.docx");
  for (const empty of ["", "???", " .. "]) assert.equal(wordFileName(empty), "test.docx");
  assert.equal(wordFileName("ж".repeat(300)), `${"ж".repeat(100)}.docx`);
  assert.equal(wordFileName("Бөлшектер: 5-сынып", "Жауаптар"), "Бөлшектер 5-сынып (Жауаптар).docx");
  assert.equal(wordFileName("ж".repeat(300), "Ответы"), `${"ж".repeat(100)} (Ответы).docx`);
  assert.equal(wordFileName("", "a/b:c"), "test (a b c).docx");
});
