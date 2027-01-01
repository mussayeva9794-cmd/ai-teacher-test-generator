import test from "node:test";
import assert from "node:assert/strict";
import { parseXml, readZip } from "./docx-reader.mjs";
import { formulaText } from "../lib/docx-math.ts";
import { mathPlain } from "../lib/math-parts.ts";
import { slidesFile } from "../lib/slides-file.ts";
import { scrambledItems } from "../lib/print-sheet.ts";

// Node has no DOM. The e2e test runs the same conversion with a browser's own DOMParser.
globalThis.DOMParser ??= class { parseFromString(html) { return parseXml(html); } };

const q = (type, question, extra = {}) => ({ id: `id-${type}`, type, question, correct_answer: "", explanation: "", skill_tag: "", ...extra });
const one = (questions, extra = {}) => ({ title: "", instructions: "", questions, ...extra });

async function build(questions, { withKey = false, locale = "ru", title = "Тест", topic = "", grade_level = "", variants, ...extra } = {}) {
  const all = variants ?? { "Variant A": one(questions, extra) };
  const blob = slidesFile({ title, topic, grade_level, variants: all }, Object.entries(all).map(([name, variant]) => ({ name, variant })), withKey, locale);
  const files = readZip(await blob.arrayBuffer());
  const names = Object.keys(files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  const slides = names.map(name => parseXml(files[name]).all("a:p").map(p => p.textContent));
  return { type: blob.type, files, names, slides };
}

const every = secret => [
  q("multiple_choice", "1", { options: ["a", "b"], correct_answer: "a", explanation: secret }), q("multiple_select", "2", { options: ["a", "b", "c"], correct_answers: ["a", "b"], explanation: secret }),
  q("true_false", "3", { options: ["Верно", "Неверно"], correct_answer: "Верно", explanation: secret }), q("short_answer", "4", { correct_answer: secret }),
  q("problem", "5", { correct_answer: secret, formula: secret, unit: "км" }), q("dictation", "6", { correct_answer: secret, dictation_mode: "dictation" }),
  q("dictation", "7", { correct_answer: secret, dictation_mode: "words" }), q("essay", "8", { correct_answer: secret, explanation: secret, criteria: [{ name: "Содержание", points: 5 }] }),
  q("ordering", "9", { items: ["x", "y", "z"], explanation: secret }), q("matching", "10", { pairs: [{ left: "l", right: "r" }, { left: "m", right: "s" }], explanation: secret }),
];

test("the package has every part PowerPoint needs, linked and with unique ids", async () => {
  const { type, files, names } = await build(every("?"), { withKey: true });
  assert.equal(type, "application/vnd.openxmlformats-officedocument.presentationml.presentation");
  for (const xml of Object.values(files)) parseXml(xml);
  const parts = parseXml(files["[Content_Types].xml"]).all("Override").map(part => part.getAttribute("PartName").slice(1));
  assert.deepEqual(parts.sort(), Object.keys(files).filter(name => !name.endsWith(".rels") && name !== "[Content_Types].xml").sort());
  for (const [name, xml] of Object.entries(files).filter(([path]) => path.endsWith(".rels"))) {
    const links = parseXml(xml).all("Relationship");
    assert.equal(new Set(links.map(link => link.getAttribute("Id"))).size, links.length);
    for (const link of links) assert.ok(files[new URL(link.getAttribute("Target"), `file:///${name.replace("_rels/", "")}`).pathname.slice(1)], `${name}: ${link.getAttribute("Target")}`);
  }
  const show = parseXml(files["ppt/presentation.xml"]);
  assert.deepEqual(show.children[0].children.map(node => node.localName), ["p:sldMasterIdLst", "p:sldIdLst", "p:sldSz", "p:notesSz"]);
  const slideIds = show.all("p:sldId").map(node => Number(node.getAttribute("id")));
  assert.equal(new Set(slideIds).size, names.length);
  assert.ok(slideIds.every(id => id >= 256));
  const master = parseXml(files["ppt/slideMasters/slideMaster1.xml"]);
  assert.deepEqual(master.children[0].children.map(node => node.localName), ["p:cSld", "p:clrMap", "p:sldLayoutIdLst", "p:txStyles"]);
  const ids = [show.all("p:sldMasterId")[0], master.all("p:sldLayoutId")[0]].map(node => Number(node.getAttribute("id")));
  assert.ok(ids[0] !== ids[1] && ids.every(id => id >= 2147483648));
  const theme = parseXml(files["ppt/theme/theme1.xml"]);
  for (const list of ["a:fillStyleLst", "a:lnStyleLst", "a:effectStyleLst", "a:bgFillStyleLst"]) assert.equal(theme.all(list)[0].children.length, 3, list);
  assert.equal(theme.all("a:clrScheme")[0].children.length, 12);
  for (const name of names) {
    const shapes = parseXml(files[name]).all("p:cNvPr").map(node => node.getAttribute("id"));
    assert.equal(new Set(shapes).size, shapes.length);
  }
});

test("without the key nothing of the answers is in any part of the file", async () => {
  const student = await build(every("SECRET"), { source_text: "SECRET" });
  const all = Object.values(student.files).join("");
  assert.ok(!all.includes("SECRET") && !all.includes("Правильный ответ") && !all.includes("accent2\"/></a:solidFill></a:rPr>"));
  assert.equal(student.slides.length, 11);
  // Nor does the look of the right option differ from the others.
  const looks = parseXml(student.files["ppt/slides/slide2.xml"]).all("a:rPr").slice(2).map(node => JSON.stringify([node.attributes, node.children[0].children[0].attributes]));
  assert.equal(looks.length, 2);
  assert.equal(new Set(looks).size, 1);
  const teacher = await build(every("SECRET"), { withKey: true });
  // The essay has no slide with an answer: its answer is the teacher's own notes.
  assert.equal(teacher.slides.length, 11 + 9);
  assert.ok(!teacher.slides.flat().includes("Ответ на вопрос 8"));
});

test("each type: the question slide, then the same question with its answer", async () => {
  const ordering = q("ordering", "Порядок", { items: ["раз", "два", "три"] });
  const { slides, files } = await build([
    q("multiple_choice", "Один", { options: ["x", "y"], correct_answer: "y", explanation: "Потому что y" }), q("multiple_select", "Много", { options: ["p", "r", "s"], correct_answers: ["p", "s"] }),
    q("true_false", "Верно?", { options: ["Верно", "Неверно"], correct_answer: "Неверно" }), ordering,
    q("matching", "Пары", { pairs: [{ left: "Франция", right: "Париж" }, { left: "Казахстан", right: "Астана" }] }),
    q("short_answer", "Кто?", { correct_answer: "Абай" }), q("problem", "Путь?", { correct_answer: "90", unit: "км" }),
    q("dictation", "Слушайте", { correct_answer: "Мама.\nРама.", dictation_mode: "dictation" }), q("dictation", "Спишите", { correct_answer: "Мама мыла раму.", dictation_mode: "copy" }),
    q("essay", "Тема", { criteria: [{ name: "Содержание", points: 5 }, { name: "Грамотность", points: 1 }] }),
  ], { withKey: true });
  const shown = scrambledItems(ordering);
  const order = ordering.items.map(item => "АБВ"[shown.indexOf(item)]).join(", ");
  assert.deepEqual(slides.slice(1), [
    ["Вопрос 1", "Один", "А) x", "Б) y"],
    ["Ответ на вопрос 1", "Один", "А) x", "Б) y", "Правильный ответ: Б) y", "Потому что y"],
    ["Вопрос 2", "Много", "Выберите все правильные ответы.", "А) p", "Б) r", "В) s"],
    ["Ответ на вопрос 2", "Много", "Выберите все правильные ответы.", "А) p", "Б) r", "В) s", "Правильный ответ: А) p; В) s"],
    ["Вопрос 3", "Верно?", "Верно", "Неверно"],
    ["Ответ на вопрос 3", "Верно?", "Верно", "Неверно", "Правильный ответ: Неверно"],
    ["Вопрос 4", "Порядок", "Назовите в правильном порядке.", ...shown.map((item, i) => `${"АБВ"[i]}) ${item}`)],
    ["Ответ на вопрос 4", "Порядок", "Назовите в правильном порядке.", ...shown.map((item, i) => `${"АБВ"[i]}) ${item}`), `Правильный ответ: ${order}`],
    ["Вопрос 5", "Пары", "Запишите рядом с цифрой подходящую букву.", "1. Франция", "А) Астана", "2. Казахстан", "Б) Париж"],
    ["Ответ на вопрос 5", "Пары", "Запишите рядом с цифрой подходящую букву.", "Правильный ответ: 1 — Б, 2 — А", "1. Франция", "А) Астана", "2. Казахстан", "Б) Париж"],
    ["Вопрос 6", "Кто?"],
    ["Ответ на вопрос 6", "Кто?", "Правильный ответ: Абай"],
    ["Вопрос 7", "Путь?", "Единица: км"],
    ["Ответ на вопрос 7", "Путь?", "Единица: км", "Правильный ответ: 90 км"],
    ["Вопрос 8", "Слушайте"],
    ["Ответ на вопрос 8", "Слушайте", "Правильный ответ: Мама.", "Рама."],
    ["Вопрос 9", "Спишите", "Мама мыла раму."],
    ["Вопрос 10", "Тема", "Содержание (5 баллов) · Грамотность (1 балл)"],
  ]);
  const bold = parseXml(files["ppt/slides/slide3.xml"]).all("a:r").filter(run => run.all("a:rPr")[0].getAttribute("b") === "1").map(run => run.textContent);
  assert.deepEqual(bold, ["Ответ на вопрос 1", "Один", "Б) y", "Правильный ответ: Б) y"]);
});

test("each variant starts from a title slide that says what the test is", async () => {
  const variants = { "Variant A": one([q("short_answer", "1?")], { instructions: "Отвечайте сами." }), "Variant B": one([q("short_answer", "2?")]) };
  const { slides } = await build([], { variants, title: "Бөлшектер", topic: "Математика", grade_level: "5-сынып", locale: "kk" });
  assert.deepEqual(slides, [
    ["Бөлшектер", "A нұсқасы", "Математика · 5-сынып", "Отвечайте сами."], ["1-сұрақ", "1?"],
    ["Бөлшектер", "B нұсқасы", "Математика · 5-сынып"], ["1-сұрақ", "2?"],
  ]);
  // One variant needs no name, and an empty line under the title is allowed.
  assert.deepEqual((await build([q("short_answer", "1?")])).slides[0], ["Тест", ""]);
});

test("markup is escaped, forbidden characters are dropped, Kazakh letters stay", async () => {
  const kazakh = "ӘәҒғҚқҢңӨөҰұҮүҺһІі";
  const nasty = `${kazakh} <a:p> & "]]>" \u0001\u000Eend 😀`;
  const { slides, files } = await build([q("multiple_choice", nasty, { options: [nasty, "a\tb\nc"] })], { title: nasty, locale: "kk" });
  const clean = `${kazakh} <a:p> & "]]>" end 😀`;
  assert.equal(slides[0][0], clean);
  assert.deepEqual(slides[1].slice(1), [clean, `A) ${clean}`, "B) a b", "c"]);
  assert.equal(parseXml(files["docProps/core.xml"]).all("dc:title")[0].textContent, clean);
  assert.match(files["ppt/slides/slide2.xml"], /lang="kk-KZ"/);
});

test("long texts get smaller letters, then more slides, and lose nothing", async () => {
  const size = ({ files }, slide = 2) => Number(parseXml(files[`ppt/slides/slide${slide}.xml`]).all("a:rPr").at(-1).getAttribute("sz")) / 100;
  const words = n => Array.from({ length: n }, (_, i) => `слово${i}`).join(" ");
  const sizes = await Promise.all([3, 60, 90, 120].map(async n => size(await build([q("short_answer", words(n))]))));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
  assert.ok(sizes[0] === 44 && sizes.at(-1) >= 20 && sizes.at(-1) < 44);
  const text = words(700);
  const copied = await build([q("dictation", "Спишите", { dictation_mode: "copy", correct_answer: text })]);
  assert.ok(copied.slides.length > 3);
  assert.equal(size(copied), 24);
  assert.equal(copied.slides.slice(1).flatMap(slide => slide.slice(1)).join(" "), `Спишите ${text}`);
  assert.equal(copied.slides[2][0], `Вопрос 1 (2/${copied.slides.length - 1})`);
  // A word wider than the slide, and a long explanation that goes on to the next slides.
  const wide = await build([q("short_answer", "Ш".repeat(900), { correct_answer: "да", explanation: words(300) })], { withKey: true });
  assert.ok(wide.slides.at(-1)[0].startsWith("Ответ на вопрос 1 (") && wide.slides.flat().join(" ").includes("слово299"));
  assert.equal(wide.slides.flat().join("").split("Ш").length - 1, 1800);
  // Instructions that do not fit under the title get slides of their own.
  const rules = await build([q("short_answer", "?")], { instructions: words(90) });
  assert.equal(rules.slides[1][0], "Вариант A");
  assert.ok(rules.slides[1].join(" ").includes("слово89"));
});

test("a formula becomes one unambiguous line without LaTeX", async () => {
  for (const [latex, text] of [
    ["\\frac{a+b}{c}", "(a+b)/c"], ["x^2-4", "x²−4"], ["\\sqrt{b^2-4ac}", "√(b²−4ac)"], ["1\\frac{1}{2}", "1 1/2"], ["x_1", "x₁"],
    ["\\frac{x+1}{2}\\notin\\mathbb{R}", "(x+1)/2∉ℝ"], ["1\\frac{1}{2}\\in\\mathbb{Q}", "1 1/2∈ℚ"], ["\\left(\\frac{a}{b}\\right)^{2}\\in\\mathbb{R}", "(a/b)²∈ℝ"],
    ["\\lim_{x\\to0}\\frac{\\sin x}{x}", "lim_(x→0)((sin x)/x)"], ["\\displaystyle\\sum_{i=1}^{10}i", "∑_(i=1)¹⁰i"], ["\\int_0^1x\\,dx", "∫₀¹x dx"], ["\\binom{n}{k}", "(C(n, k))"],
    ["\\vec{a}", "a\u20D7"], ["\\overline{AB}", "A\u0305B\u0305"], ["\\underline{x}", "x"], ["\\underbrace{a+b}_{n}", "(a+b)_(n)"], ["\\xrightarrow{t}", "→^(t)"],
    ["\\begin{cases}x+y=1\\\\x-y=2\\end{cases}", "{x+y=1; x−y=2"], ["\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "(1 2; 3 4)"], ["{a+b}^{2k}", "(a+b)^(2k)"], ["\\sqrt[n]{a+b}", "ⁿ√(a+b)"],
    ["\\phantom{9}5", "5"], ["\\foo{x}", "x"], ["\\frac{", ""],
  ]) assert.equal(formulaText(latex), text, latex);
  const { slides, files } = await build([q("multiple_choice", "$\\frac{1}{2}$ и $\\mathbb{N}$, \\frac{a}{b} \\times 2, \\left(1/2\\right) \\sqrt[3]{x}, от $5 до $10", { options: ["$\\frac{$", "C:\\temp"] })]);
  assert.deepEqual(slides[1].slice(1), ["1/2 и ℕ, a/b × 2, (1/2) ³√x, от $5 до $10", "А)", "Б) C:\\temp"]);
  assert.ok(!files["ppt/slides/slide2.xml"].includes("\\frac"));
});

// mathPlain refuses \mathbb, so the same formula with it at the end goes the longer way.
const longer = latex => formulaText(`${latex},\\mathbb{R}`).replace(/,ℝ$/, "");

test("a formula too complex for mathPlain keeps its meaning", () => {
  for (const [latex, text] of [
    ["\\sqrt{2}x\\in\\mathbb{R}", "(√2)x∈ℝ"], ["\\forall x\\geq 0:\\ \\sqrt{x}^2=x", "∀x≥0: (√x)²=x"], ["{x^2}^3\\in\\mathbb{R}", "(x²)³∈ℝ"], ["\\log_2 8\\in\\mathbb{N}", "log₂8∈ℕ"],
    ["\\mathbb{R}\\sqrt[3]{x}y", "ℝ(³√x)y"],
  ]) assert.equal(formulaText(latex), text, latex);
  for (const [latex, text] of [
    // Roots: with a factor after them, as a base, one in another, a degree that could be taken for a power.
    ["\\sqrt{x}y", "(√x)y"], ["\\sqrt{2}2", "(√2)2"], ["\\sqrt{4}a", "(√4)a"], ["{\\sqrt2}x", "(√2)x"], ["\\sqrt{\\sqrt{2}x}y", "(√((√2)x))y"], ["{\\sqrt{x}^2}^3", "((√x)²)³"],
    ["2\\sqrt[3]{x}", "2(³√x)"], ["x^3\\sqrt{2}", "x³(√2)"], ["\\sqrt[n]{a}^2", "(ⁿ√a)²"], ["\\sqrt2\\sin x", "(√2) sin x"], ["\\sqrt2+1", "√2+1"],
    // Fractions: before and after a factor, as a base, a mixed number and a product.
    ["x\\frac{a}{b}", "x(a/b)"], ["\\frac{a}{b}\\frac{c}{d}", "(a/b)(c/d)"], ["{\\frac{a}{b}}^2", "(a/b)²"], ["\\sum_{i=1}^{n}\\frac{1}{i}", "∑_(i=1)ⁿ(1/i)"],
    ["2\\frac{1}{2}", "2 1/2"], ["2\\left(\\frac{1}{2}\\right)", "2(1/2)"], ["2\\frac{1}{2}x", "2(1/2)x"], ["2\\frac{1}{2}\\,x", "2(1/2) x"],
    ["2\\frac{1}{2}\\text{ км}", "2 1/2 км"], ["2\\frac{1}{2}\\text{км/ч}", "2 1/2 км/ч"], ["2\\frac{1}{2}\\,\\text{м}", "2 1/2 м"], ["2\\frac{1}{2}\\mathrm{kg}", "2 1/2 kg"], ["2\\frac{1}{2}\\%", "2 1/2 %"], ["5\\text{ км}^2", "5 км²"], ["\\int_0^1\\frac{1}{x}dx", "∫₀¹(1/x)dx"],
    // Longer bases, signs over and under, an empty base, cells of a matrix.
    ["{-x}^2", "(−x)²"], ["{x_1}^2", "(x₁)²"], ["x_1^2", "x₁²"], ["{ab}^n", "(ab)ⁿ"], ["a^{b^c}", "a^(b^(c))"], ["\\binom{n}{k}^2", "(C(n, k))²"], ["f'^2", "f′²"],
    ["\\vec{a}^2", "a\u20D7²"], ["\\overrightarrow{AB}", "AB\u20D7"], ["\\vec{AB}^2", "(AB\u20D7)²"], ["\\vec{a+b}", "(a+b)\u20D7"], ["\\overline{AB}^2", "(A\u0305B\u0305)²"], ["\\overbrace{a+b}^{n}", "(a+b)^(n)"], ["f\\circ g", "f∘g"], ["90^\\circ", "90°"],
    ["4{}_1^1\\mathrm{H}", "4 ₁¹H"], ["\\begin{pmatrix}1&-2\\\\3&4\\end{pmatrix}", "(1, −2; 3 4)"],
    // Names of functions.
    ["\\sin x\\cos x", "sin x cos x"], ["x\\ln y", "x ln y"], ["\\mathrm{tg}^2x", "tg²x"], ["\\operatorname{ctg}x", "ctg x"], ["\\lg x", "lg x"], ["\\log_a b", "log_(a)b"], ["2\\mathrm{NaOH}", "2 NaOH"],
  ]) assert.equal(longer(latex), text, latex);
});

test("both ways of writing a formula say the same", () => {
  const same = text => text.replace(/\s/g, "").replace(/-/g, "−");
  for (const latex of ["\\sqrt{x}y", "\\sqrt{2}2", "\\sqrt{2}|x|", "\\sqrt{x}!", "\\sqrt{x^2}", "(\\sqrt{2})^2", "\\sqrt{x+1}^2", "\\sqrt2\\cdot x", "\\sqrt{2,5}", "\\frac{a}{b}x", "\\frac{a}{b}^2", "\\left(\\frac{a}{b}\\right)^2",
    "a:\\frac{b}{c}", "\\frac{\\frac{a}{b}}{c}", "\\frac{a}{\\frac{b}{c}}", "\\sqrt{\\frac{a}{b}}", "\\frac{1}{\\sqrt2}", "\\frac{\\sqrt2}{2}x", "-\\frac{1}{2}", "(-x)^2", "x_1^2", "x^{2n}y", "\\sin^2x", "\\sin\\frac{x}{2}", "\\log_2 8",
    "x^{\\frac{1}{2}}", "e^{\\sqrt2}x", "\\frac{x+1}{2}(y-1)", "\\frac{1}{2}\\cdot\\frac{3}{4}", "\\frac{d}{dx}f", "3\\cdot10^{-5}", "\\frac{-b\\pm\\sqrt{b^2-4ac}}{2a}", "\\arcsin\\sqrt{x}y", "5\\,\\text{см}^2"]) {
    assert.ok(mathPlain(`$${latex}$`), latex);
    assert.equal(same(longer(latex)), same(mathPlain(`$${latex}$`)), latex);
  }
});

test("backslashes that are not formulas stay as they are", async () => {
  const programming = [
    "Регулярное выражение \\d{3} означает", "Что выведет print(\"a\\nb{0}\")?", "Шаблон \\b[a-z]{2}\\b находит", "print(\"x\\ne\")", "\\t, \\n, \\w+, \\s{2,}, \\u{1F600}, \\x41",
    "C:\\text\\new\\left\\right.txt", "D:\\temp\\fractions\\sqrt.py", "\\begin{tabular}", "\\new{x}",
  ];
  const { slides } = await build([q("multiple_choice", programming[0], { options: programming })]);
  assert.deepEqual(slides[1].slice(1), [programming[0], ...programming.map((text, i) => `${"АБВГДЕЖЗ9"[i]}) ${text}`)]);
  const typed = await build([q("short_answer", "\\dfrac{a}{b}, \\sqrt[3]{x}, \\left(1/2\\right), \\sqrt{\\frac{a}{b}}, 2 \\times 3, \\mathrm{tg} x, \\vec{AB}, a \\ne b")]);
  assert.equal(typed.slides[1][1], "a/b, ³√x, (1/2), √(a/b), 2 × 3, tg x, AB\u20D7, a ≠ b");
});

test("a mixed number before a unit is not a product", () => {
  for (const [latex, text] of [
    ["2\\frac{1}{2}\\text{ км}", "2 1/2 км"], ["2\\frac{1}{2}\\,\\text{кг}", "2 1/2 кг"], ["1\\frac{3}{4}\\,\\mathrm{м}", "1 3/4 м"], ["3\\frac{1}{3}\\%", "3 1/3 %"], ["2 \\frac{1}{2} \\text{км/ч}", "2 1/2 км/ч"],
    ["12\\dfrac{11}{15}\\text{ см}", "12 11/15 см"], ["2\\frac12\\text{ м}^2", "2 1/2 м²"], ["3\\cdot 2\\frac12\\text{ км}", "3· 2 1/2 км"], ["2\\frac{1}{2}\\text{ км}+1\\frac{1}{4}\\text{ км}", "2 1/2 км+1 1/4 км"], ["2\\frac{1}{2}", "2 1/2"],
    // Products and letters keep their brackets, however they are spaced.
    ["2\\left(\\frac{1}{2}\\right)\\text{ км}", "2(1/2)км"], ["2 \\left(\\frac{1}{2}\\right)\\text{ км}", "2(1/2)км"], ["2 (\\frac{1}{2})\\text{ км}", "2(1/2)км"], ["2 (1/2)\\text{ км}", "2(1/2)км"],
    ["2\\frac{1}{2}x", "2 (1/2)x"], ["x^2 \\frac{1}{2}", "x² 1/2"], ["x^2\\frac{1}{2}\\text{ км}", "x² (1/2)км"], ["x\\frac{1}{2}\\text{ км}", "x (1/2)км"], ["2\\frac{a}{2}\\text{ км}", "2 (a/2)км"], ["\\frac{1}{2}\\text{ км}", "(1/2)км"],
  ]) {
    assert.ok(mathPlain(`$${latex}$`), latex);
    assert.equal(formulaText(latex), text, latex);
  }
});
