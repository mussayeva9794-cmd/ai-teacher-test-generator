import test from "node:test";
import assert from "node:assert/strict";
import { checkDictation, DEFAULT_NORMS } from "../lib/dictation.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { demoVariant } from "../lib/demo-test.ts";
import { fixLetters, fixQuestion, fixText } from "../lib/lookalike-letters.ts";
import { QUESTION_TYPES, WRITTEN_TYPES, questionProblem } from "../lib/question-validation.ts";
import { needsTeacher, questionScore } from "../lib/scoring.ts";
import { canCheck, checkTest } from "../lib/test-check.ts";

// The foreign letters are written as codes below, because nobody can see them in this file either.
const fixes = (...pairs) => { for (const [from, to] of pairs) { assert.notEqual(from, to); assert.equal(fixText(from), to, `${from} -> ${to}`); assert.equal(fixText(to), to, to); } };
const keeps = (...texts) => { for (const text of texts) assert.equal(fixText(text), text, text); };

const I = "\u0069", CAP_I = "\u0049"; // Latin i and I
const KK_I = "\u0456", KK_CAP_I = "\u0406"; // Cyrillic і and І

test("Latin letters in Kazakh and Russian words become Cyrillic", () => {
  fixes(
    [`к${I}тап`, `к${KK_I}тап`], [`б${I}л${I}м`, `б${KK_I}л${KK_I}м`], [`${I}шк${I}`, `${KK_I}шк${KK_I}`], [`${I}здеу`, `${KK_I}здеу`], [`${I}лгек`, `${KK_I}лгек`],
    [`Б${CAP_I}Л${CAP_I}М`, `Б${KK_CAP_I}Л${KK_CAP_I}М`],
    ["қ\u0061л\u0061", "қала"], ["мо\u0063ква", "москва"], ["м\u0065кт\u0065п", "мектеп"], ["\u006Fқушы", "оқушы"], ["\u004Fқушы", "Оқушы"], ["қала\u0070", "қалар"], ["ба\u0078ыт", "бахыт"], ["с\u0079рет", "сурет"],
    ["жи\u0068аз", "жи\u04BBаз"], ["қа\u0068арман", "қа\u04BBарман"],
    ["Г\u0045ОМ\u0045ТРИЯ", "ГЕОМЕТРИЯ"], ["ГЛ\u0041\u0042\u0041", "ГЛАВА"], ["Д\u0048\u004B", "ДНК"], ["ЛА\u0054\u0049\u004D", "ЛАТ\u0406М"], ["Г\u0049\u0050\u0058\u0043\u004F", "Г\u0406РХСО"],
    ["НА\u0059ЧНЫЙ", "НАУЧНЫЙ"],
  );
  assert.equal(fixText("Это «сл\u006Fво», и (сл\u006Fва)."), "Это «слово», и (слова).");
  assert.equal(fixText("сл\u006Fво-сл\u006Fво"), "слово-слово");
});

test("Cyrillic letters in English words become Latin", () => {
  fixes(["\u0441at", "cat"], ["\u0421lass", "Class"], ["\u0430pple", "apple"], ["b\u043E\u043Ek", "book"], ["st\u0443le", "style"], ["\u04BBouse", "house"], ["f\u0456sh", "fish"], ["\u0423esterday", "Yesterday"], ["\u041Dello", "Hello"]);
  assert.equal(fixText("The \u0441at sat on the mat."), "The cat sat on the mat.");
  assert.equal(fixText("Переведите слово «d\u043Eg»"), "Переведите слово «dog»");
});

test("words in one alphabet stay as they are", () => {
  keeps("", "Қазақстанның елордасы қай қала? Бірінші қаһарман үшін әңгіме.", "Съешь ещё этих мягких французских булок", "The quick brown fox jumps over a lazy dog, HIKE, COME", "Qazaqstan naïve café ıssı", "сор хор СОР НОС ОКО", "cop sex COP HIM", "Переведите на английский слово apple: яблоко, алма", "B2B Wi-Fi e-mail iPhone YouTube TOEFL IELTS", "Київ Ґете їжак");
  // A decomposed letter is still one letter of its alphabet.
  keeps("и\u0306од", "cafe\u0301");
});

test("physics, chemistry and units stay as they are", () => {
  const C = { A: "\u0041", E: "\u0045", T: "\u0054", P: "\u0050", M: "\u004D", H: "\u0048", I: "\u0049", B: "\u0042", K: "\u004B", X: "\u0058" };
  keeps(...["кин", "пот", "полн", "ип", "кинетикалық"].map(index => C.E + index), `${C.T}кип`, `${C.T}плавления`, `${C.T}воды`, `${C.P}атм`, `${C.P}полезн`, `${C.M}Земли`, `${C.H}макс`, `${C.I}общ`, `${C.I}лампы`, `${C.I}рез`, `${C.B}внеш`, `${C.A}полезн`, `${C.K}упр`, `${C.X}нач`, "Mr", "Ar", "Vср", "Uср", "Rобщ", "Fтр", "Fтяж", "Fауыр", "Vх", "Vхр", "Rсе", "mводы", "tпл");
  keeps("cводы", "cмұз", "pводы", "pатм", "xмакс", "yнач", "hмакс", "aср", "aцентр", "iмакс", "iср", "iобщ");
  keeps(`${C.E}кин = ${C.E}пот, ${C.E}кин/${C.E}пот`, `Чему равна ${C.E}кин тела массой 2 кг?`, "ΔEкин", "WEк");
  keeps("\u0415max", "\u0420min", "\u0422max", "\u0415kin"); // a Cyrillic capital with a Latin index
  keeps("H2SO4", "СuSO4", "НCl", "КOH", "KОН", "КNO3", "НNO3", "NаCl", "СаCO3", "С2H5OH", "Сl2", "CаO", "NН3", "СН3СOОН", "pH", "рH", "pНтың");
  keeps("кBт", "кBт·ч", "МBт", "МПa", "кПa", "мкA", "кOм", "кHz", "5cм", "12кBт", "cм", "cм²", "м/c", "км/c", "кг·м/c²", "10 cек.");
  keeps("XIXв", "XXв", "XXғ", "XVIII ғасыр", "IIIтоқсан", "XX ғасыр", "витаминC", "ГОСТ", "PCда");
});

test("formulas, addresses, code and places for numbers stay as they are", () => {
  const bad = `к${I}тап`, good = `к${KK_I}тап`;
  keeps(`$${bad}$`, `$x_{м\u0061кс}$`, `$\\text{${bad}}$`, `\\text{${bad}}`, `x_м\u0061кс`, `{${bad}}`);
  keeps(`https://site.kz/${bad}`, `www.${bad}.kz`, `${bad}.kz`, `${bad}@mail.ru`, `${bad}.docx`, `\`${bad} ${bad}\``, `<${bad}>`, `a=${bad}`, `1${bad}`, `${bad}2`, `#${bad}`);
  assert.equal(fixText(`${bad} $${bad}$ ${bad}@mail.ru \`${bad}\` ${bad}.`), `${good} $${bad}$ ${bad}@mail.ru \`${bad}\` ${good}.`);
  // Prices are not formulas.
  assert.equal(fixText(`${bad} $5, ${bad} $10`), `${good} $5, ${good} $10`);
});

test("when it is not certain what is wrong, nothing is changed", () => {
  // k, m, n, t have no exact look-alike; letters of both alphabets stand side by side.
  keeps("кiтaпm", "сkола", "Wi-Fiда", "Googleдің", "emailы", "αкiтап");
  // A Latin word with a Russian or Kazakh ending, in a text with such words.
  keeps("Что такое Telegramе и Wordу?", "Запишите в Facebookе ответ");
  // "Ү" and "У" are both possible here; next to "ч" or "щ" only "У" is.
  keeps("ТЫНЫШЫ\u0059", "\u0059лкен", `С\u0059РЕТ${CAP_I}`);
  fixes(["ТИПИ\u0059ЧЩ", "ТИПИУЧЩ"]);
  keeps("н\u0065", "т\u0061"); // too short
  // Every letter here is in both alphabets.
  keeps("\u0069рі", "\u0441oх", "\u0421OР");
});

const E = "\u0435", A = "\u0430", U = "\u0443"; // Cyrillic е, а, у

test("a Latin word with a Russian or Kazakh ending stays as it is", () => {
  keeps(`в Zoom${E}`, `в Telegram${E}`, `Мы в Zoom${E}`, `Excel${U}`, `Zoom${A}`, `Не Word${E} а`, `Zoom${E}`, `Zoom${E}?`, `Tel${E}gram${E}`);
  const answers = { explanation: "", skill_tag: "", correct_answer: "Skype" };
  for (const question of ["Где проходит урок?", "Сабақ қайда өтеді?", "Урок в", "Zoom а"]) {
    const source = { id: "z", type: "multiple_choice", question, options: [`Zoom${E}`, "Skype", `Excel${U}`], ...answers };
    assert.deepEqual(fixQuestion(source), { question: source, words: [], typed: false });
  }
  // No Cyrillic word but no English one either: the language is not known.
  keeps(`1. Zoom${E}, Word${A}`);
  const short = { id: "z", type: "short_answer", question: "Где проходит урок?", explanation: "", skill_tag: "", correct_answer: `в Zoom${E}` };
  assert.deepEqual(fixQuestion(short).words, []);
  assert.deepEqual(fixQuestion({ ...short, correct_answer: `Zoom${E}` }).words, []);
  // In an English question it can only be a mistake.
  assert.equal(fixText(`An appl${E} a day`), "An apple a day");
  const english = { id: "e", type: "multiple_choice", question: "Which one is a fruit?", options: [`appl${E}`, "chair"], explanation: "", skill_tag: "food", correct_answer: `appl${E}` };
  assert.deepEqual(fixQuestion(english).question, { ...english, options: ["apple", "chair"], correct_answer: "apple" });
});

test("one wrong first letter counts where the student types the answer", () => {
  const typed = (correct_answer, type = "short_answer") => fixQuestion({ id: "t", type, question: "Сұрақ", explanation: "", skill_tag: "", correct_answer, ...(type === "dictation" ? { dictation_mode: "dictation" } : {}) });
  const words = [["\u0041стана", "Астана"], ["\u0041лматы", "Алматы"], ["\u0063әлем", "сәлем"], ["\u004Dосква", "Москва"], ["\u0070ека", "река"], ["\u0041ЛМАТЫ", "АЛМАТЫ"], ["\u0041ҚШ", "АҚШ"], ["\u004BПД", "КПД"], ["\u0048икель", "Никель"], ["\u0042ода", "Вода"], ["\u004Dай", "Май"], ["\u0065кі", "екі"], ["\u0049ле", "\u0406ле"]];
  for (const [from, to] of words) {
    for (const type of ["short_answer", "dictation"]) assert.deepEqual([typed(from, type).question.correct_answer, typed(from, type).typed], [to, true], `${to} ${type}`);
    keeps(from); // elsewhere the caution stays
  }
  assert.equal(typed("В 1998 году \u0041стана – столица.", "dictation").question.correct_answer, "В 1998 году Астана – столица.");
  const options = { id: "o", type: "multiple_choice", question: "Сұрақ", options: ["\u0041стана", "Тараз"], explanation: "", skill_tag: "", correct_answer: "\u0041стана" };
  assert.deepEqual(fixQuestion(options).words, []);

  const indexes = ["кин", "пот", "кип", "пл", "атм", "абс", "общ", "воды", "нач", "кон", "ср", "мех", "полез", "полезн", "полезная", "внешн", "потенц", "нагр", "пружины", "кинетическая", "плавления", "макс", "мин", "тр", "земли", "меди", "льда", "толық", "пайдалы", "жалпы", "орт", "орташа", "бастапқы", "қайнау", "балқу", "судың", "дене", "ғасыр", "век", "тоқсан"];
  for (const index of indexes) for (const sign of ["\u0045", "\u0054", "\u0050", "\u0041", "\u0063", "\u0070", "\u0058"]) {
    for (const type of ["short_answer", "dictation"]) assert.deepEqual(typed(sign + index, type).words, [], sign + index);
  }
  for (const text of ["\u0041стана = 5", "\u0041стана 2", "\u0041стана + \u004Dосква", "x = \u0070ека", "XXғасыр", "\u0045КИН", "\u0054ПЛ", "\u0050тм", "\u0054зм", "MПа", "кBт"]) assert.deepEqual(typed(text).words, [], text);
});

test("a typed word whose other letters are all in both alphabets is corrected too", () => {
  const typed = (type, correct_answer, extra = {}) => fixQuestion({ id: "t", type, question: "Сұрақ", explanation: "", skill_tag: "", correct_answer, ...extra });
  const words = [["\u0043ахар", "Сахар"], ["\u0063ахар", "сахар"], ["\u0043оус", "Соус"], ["\u0070оса", "роса"], ["\u0058ор", "Хор"], ["\u004Fсе", "Осе"], ["\u0043АХАР", "САХАР"]];
  for (const [from, to] of words) {
    for (const type of ["short_answer", "dictation"]) assert.deepEqual(typed(type, from), { question: { ...typed(type, to).question }, words: [from], typed: true }, `${to} ${type}`);
    keeps(from);
    assert.deepEqual(typed("multiple_choice", from, { options: [from, "тұз"] }).words, []);
    assert.deepEqual(typed("short_answer", "тұз", { explanation: from, question: `Сұрақ ${from}` }).words, []);
  }
  for (const text of ["\u0054ср", "\u0043су", "\u0050пара", "\u004BОН", "\u0048СООН", "\u0041ВС", "\u0041ВСЕ", "\u004Fху", "\u0063ос", "\u0043ахар 5", "\u0043ахар = \u0070оса", "Vср", "Rсе", "\u0058Хв"]) {
    assert.deepEqual(typed("short_answer", text).words, [], text);
  }
  // In an English question this may as well be "Too".
  assert.deepEqual(fixQuestion({ id: "t", type: "short_answer", question: "Fill the gap", explanation: "", skill_tag: "", correct_answer: "\u0054оо" }).words, []);
});

test("the language is read from every text of the question, the criteria of an essay too", () => {
  const essay = { id: "e", type: "essay", question: "Write about school", explanation: "", skill_tag: "", correct_answer: "", criteria: [{ name: `Урок в Zoom${E}`, points: 5 }] };
  assert.deepEqual(fixQuestion(essay), { question: essay, words: [], typed: false });
  const two = { ...essay, criteria: [{ name: `Zoom${E}`, points: 5 }, { name: "Грамотность", points: 5 }] };
  assert.deepEqual(fixQuestion(two).words, []);
  assert.equal(fixQuestion({ ...essay, criteria: [{ name: `The languag${E}`, points: 5 }] }).question.criteria[0].name, "The language");
  assert.deepEqual(fixQuestion({ ...essay, question: `Write about Zoom${E}`, criteria: [], source_reference: "Учебник" }).words, []);
});

test("a work of one question is offered the check only for its letters", () => {
  const { short_answer, dictation } = samples;
  const clean = [fixQuestion(short_answer).question, fixQuestion(dictation).question];
  for (const list of [[dictation], [short_answer], [dictation, short_answer], [clean[1], short_answer]]) assert.equal(canCheck(list), true);
  for (const list of [[], [clean[0]], [clean[1]], clean]) assert.equal(canCheck(list), false);
});

test("a word is never fixed twice and the length never changes", () => {
  for (const text of [`к${I}тап`, "\u0441at", "Это сл\u006Fво $a$ и сл\u006Fво"]) {
    assert.equal(fixText(fixText(text)), fixText(text));
    assert.equal(fixText(text).length, text.length);
  }
});

const bad = `к${I}тап`, good = `к${KK_I}тап`;
const base = (type, extra) => ({ id: type, type, question: `Сұрақ ${bad}`, explanation: `Түсінік ${bad}`, skill_tag: bad, correct_answer: "", ...extra });
const samples = {
  multiple_choice: base("multiple_choice", { options: [bad, "дәптер", "қалам"], correct_answer: bad }),
  multiple_select: base("multiple_select", { options: [bad, `мект${"\u0065"}п`, "қалам"], correct_answers: [bad, "мект\u0065п"] }),
  true_false: base("true_false", { options: ["Дұрыс", "Бұрыс"], correct_answer: "Бұрыс" }),
  short_answer: base("short_answer", { correct_answer: bad }),
  matching: base("matching", { pairs: [{ left: bad, right: "book" }, { left: "мысық", right: "\u0441at" }] }),
  ordering: base("ordering", { items: ["бірінші", bad, "үшінші"] }),
  problem: base("problem", { question: `${bad} {v} м/с, {t} с`, formula: "v*t", unit: "м", tolerance: 1, answer_kind: "number", variables: [{ name: "v", min: 2, max: 9, step: 1 }, { name: "t", min: 2, max: 9, step: 1 }] }),
  dictation: base("dictation", { dictation_mode: "dictation", correct_answer: `Бұл ${bad}.` }),
  essay: base("essay", { correct_answer: bad, criteria: [{ name: bad, points: 5 }] }),
};

test("every question type is corrected, stays valid and keeps its key", () => {
  assert.deepEqual(Object.keys(samples).sort(), [...QUESTION_TYPES, ...WRITTEN_TYPES].sort());
  for (const [type, source] of Object.entries(samples)) {
    const before = structuredClone(source), { question, words, typed } = fixQuestion(source);
    assert.deepEqual(source, before, `${type}: the original is not touched`);
    assert.equal(questionProblem(question), null, type);
    assert.ok(words.includes(bad), type);
    assert.equal(JSON.stringify(question).includes(bad), false, type);
    assert.equal(typed, type === "short_answer" || type === "dictation", type);
    assert.deepEqual(fixQuestion(question), { question, words: [], typed: false }, type);
    assert.deepEqual([question.id, question.type, Object.keys(question)], [source.id, source.type, Object.keys(source)]);
  }
  const fixed = Object.fromEntries(Object.entries(samples).map(([type, source]) => [type, fixQuestion(source).question]));
  assert.equal(fixed.multiple_choice.correct_answer, fixed.multiple_choice.options[0]);
  assert.equal(questionScore(fixed.multiple_choice, good), 1);
  assert.deepEqual(fixed.multiple_select.correct_answers, [good, "мектеп"]);
  assert.equal(questionScore(fixed.multiple_select, fixed.multiple_select.options.slice(0, 2)), 1);
  assert.equal(questionScore(fixed.true_false, "Бұрыс"), 1);
  assert.deepEqual(fixed.matching.pairs, [{ left: good, right: "book" }, { left: "мысық", right: "cat" }]);
  assert.equal(questionScore(fixed.matching, { [good]: "book", мысық: "cat" }), 1);
  assert.deepEqual(fixed.ordering.items, ["бірінші", good, "үшінші"]);
  assert.equal(questionScore(fixed.ordering, ["бірінші", good, "үшінші"]), 1);
  for (const field of ["formula", "unit", "variables", "correct_answer"]) assert.deepEqual(fixed.problem[field], samples.problem[field]);
  assert.match(fixed.problem.question, /\{v\} м\/с, \{t\} с/);
  assert.equal(fixed.essay.criteria[0].name, good);
});

test("what the remark says about grading is true", () => {
  // Typed: a right answer is not counted until the teacher looks; after the correction it is.
  assert.equal(questionScore(samples.short_answer, good), 0);
  assert.equal(needsTeacher(samples.short_answer, good), true);
  const short = fixQuestion(samples.short_answer).question;
  assert.equal(questionScore(short, good), 1);
  assert.equal(needsTeacher(short, good), false);
  const mistakes = ({ correct_answer }) => checkDictation(correct_answer, `Бұл ${good}.`, "dictation", DEFAULT_NORMS.dictation).spelling;
  assert.equal(mistakes(samples.dictation), 1);
  assert.equal(mistakes(fixQuestion(samples.dictation).question), 0);
  // Chosen, not typed: the student sends the stored text itself, so nothing is lost.
  assert.equal(questionScore(samples.multiple_choice, bad), 1);
  assert.equal(questionScore(samples.ordering, samples.ordering.items), 1);
});

test("the key follows its option even when it is stored in another case", () => {
  // A leading capital I before Cyrillic letters may be the current, so the option stays, and the key with it.
  const kept = { ...samples.multiple_choice, options: [`${CAP_I}ш${KK_I}`, "сырт", "орта"], correct_answer: `${I}ш${KK_I}` };
  assert.equal(questionProblem(fixQuestion(kept).question), null);
  const changed = { ...samples.multiple_choice, options: [`К${I}тап`, "сырт", "орта"], correct_answer: ` ${bad}` };
  assert.equal(fixQuestion(changed).question.correct_answer, `К${KK_I}тап`);
  // The key typed in the right letters finds its option again.
  const broken = { ...samples.multiple_choice, correct_answer: good };
  assert.equal(questionProblem(broken), "correct_missing");
  assert.equal(questionProblem(fixQuestion(broken).question), null);
});

test("the check names the questions and words, and where typed answers suffer", () => {
  const clean = { ...samples.ordering, id: "clean", question: "Реттеңіз", explanation: "Иә", skill_tag: "тіл", items: ["бір", "екі", "үш"] };
  const mild = { ...clean, id: "mild", question: `Қай ${bad}? ${bad}` };
  const { findings, skipped } = checkTest([clean, mild, samples.short_answer, samples.dictation]);
  assert.deepEqual(findings[0], { kind: "letters", numbers: [2, 3, 4], total: 4, letters: { words: [2, 3, 4].map(number => ({ number, word: bad })), short: [3], dictation: [4] } });
  assert.deepEqual(skipped, [4]);
  // An unfinished question is looked at too.
  assert.equal(checkTest([{ ...clean, question: bad, items: [] }, clean]).findings[0].kind, "letters");
  assert.deepEqual(checkTest([clean, { ...samples.true_false, question: "Су қайнайды", explanation: "Иә", skill_tag: "су" }]).findings, []);
});

test("the correction reaches every variant and leaves the rest alone", () => {
  const variant = (title, questions) => ({ title, instructions: bad, questions, source_text: bad });
  const variants = { "Variant A": variant("A", [samples.short_answer, samples.matching]), "Variant B": variant("B", [samples.multiple_choice]) };
  const before = structuredClone(variants), fixed = fixLetters(variants);
  assert.deepEqual(variants, before);
  assert.equal(fixed.count, 4);
  assert.deepEqual(Object.keys(fixed.variants), ["Variant A", "Variant B"]);
  for (const name of Object.keys(variants)) {
    assert.equal(checkTest(fixed.variants[name].questions).findings.some(({ kind }) => kind === "letters"), false);
    assert.deepEqual({ ...fixed.variants[name], questions: 0 }, { ...variants[name], questions: 0 });
  }
  assert.deepEqual(fixLetters(fixed.variants), { variants: fixed.variants, count: 0 });
});

test("fields of any shape do not break it", () => {
  for (const type of Object.keys(samples)) {
    for (const junk of [null, 5, "abc", [null, 5], {}]) fixQuestion({ id: "x", type, question: junk, options: junk, items: junk, pairs: junk, criteria: junk, correct_answer: junk, correct_answers: junk, explanation: junk, skill_tag: junk });
  }
});

test("the demo tests and the interface's own examples raise no alarm", () => {
  for (const locale of ["ru", "kk", "en"]) assert.equal(fixLetters({ A: demoVariant(locale) }).count, 0, locale);
  const texts = (value) => typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
  for (const [locale, t] of Object.entries(dictionaries)) for (const text of texts(t)) assert.equal(fixText(text), text, locale);
});

test("the texts about letters read right in every language", () => {
  const { ru, kk, en } = dictionaries;
  assert.deepEqual([1, 2, 11, 21].map(n => /^Буквы исправлены в (\d+ \S+)\. Сохраните/.exec(ru.check.lettersFixed(n))[1]), ["1 слове", "2 словах", "11 словах", "21 слове"]);
  assert.match(ru.check.lettersShort("2, 5", true), /^Вопросы № 2, 5: /);
  assert.match(kk.check.lettersFixed(3), /^3 сөздегі .*сақтаңыз\.$/);
  assert.match(en.check.lettersFixed(1), /1 word\. Save the test/);
});
