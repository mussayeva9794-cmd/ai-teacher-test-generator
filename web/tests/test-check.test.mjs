import test from "node:test";
import assert from "node:assert/strict";
import { demoVariant } from "../lib/demo-test.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";
import { canCheck, checkTest } from "../lib/test-check.ts";

let count = 0;
const base = () => ({ id: `q${++count}`, explanation: "Потому что", skill_tag: "тема" });
const choice = (question, options, correct_answer = options[0], extra = {}) => ({ ...base(), type: "multiple_choice", question, options, correct_answer, ...extra });
const short = (question, correct_answer, extra = {}) => ({ ...base(), type: "short_answer", question, correct_answer, ...extra });
const claim = (question, correct_answer) => ({ ...base(), type: "true_false", question, options: ["Верно", "Неверно"], correct_answer });
const problem = (question, extra = {}) => ({ ...base(), type: "problem", question, correct_answer: "", formula: "v*t", unit: "м", tolerance: 1, answer_kind: "number", variables: [{ name: "v", min: 2, max: 9, step: 1 }, { name: "t", min: 2, max: 9, step: 1 }], ...extra });
const essay = () => ({ ...base(), type: "essay", question: "Эссе", correct_answer: "", criteria: [{ name: "Тема", points: 5 }] });
const other = (i) => short(`Термин номер ${i}`, `ответ ${i}`);
const found = (questions) => checkTest(questions).findings.map(({ kind, numbers }) => [kind, numbers]);
const silent = (...questions) => assert.deepEqual(found(questions), [], questions.map(({ question }) => question).join(" | "));
const same = (...questions) => assert.deepEqual(found(questions), [["same", questions.map((_, i) => i + 1)]], questions.map(({ question }) => question).join(" | "));

test("the same question is found in another wording, case, word order and word form", () => {
  const cities = ["Астана", "Алматы", "Шымкент"];
  same(choice("Столица Казахстана?", cities), choice(" столица  казахстана", ["Тараз", "Актау", "Астана"], "Астана"));
  same(choice("Какой город является столицей Казахстана?", cities), short("Назовите столицу Казахстана.", "астана"));
  same(choice("Самая длинная река в Казахстане?", ["Иртыш", "Или", "Чу"]), choice("Какая река Казахстана самая длинная?", ["Чу", "Урал", "Иртыш"], "Иртыш"));
  same(choice("Қазақстанның астанасы қай қала?", cities), choice("Қазақстан астанасы қалай аталады?", cities), choice("Қазақстанның астанасын көрсетіңіз", cities));
  same(short("Фотосинтез өсімдіктің қай мүшесінде жүреді?", "жапырақ"), short("Өсімдіктің қай мүшесінде фотосинтез жүреді?", "жапырақ"));
  same(short("Роман «Абай жолы» написал кто?", "Мухтар Ауэзов"), short("Кто написал роман «Абай жолы»?", "Мухтар Ауэзов"));
  same(short("Решите уравнение $x^2 = 9$, $x > 0$", "3"), short("Решите уравнение $x^2=9$, $x>0$.", "3"));
  same(problem("Путь за {t} с при {v} м/с?"), problem("Путь за {t} с при {v} м/с?"));
  const pairs = [{ left: "1/2", right: "0,5" }, { left: "1/4", right: "0,25" }];
  same({ ...base(), type: "matching", question: "Сопоставьте", pairs, correct_answer: "" }, { ...base(), type: "matching", question: "Сопоставьте", pairs: [...pairs].reverse(), correct_answer: "" });
});

test("repeats are grouped and keep the numbers of the test, past questions that are not checked", () => {
  assert.deepEqual(found([other(1), essay(), short("Столица Казахстана", "Астана"), short("", "x"), other(2), short("Столица Казахстана?", "Астана"), other(1)]), [["same", [1, 7]], ["same", [3, 6]]]);
  assert.deepEqual(checkTest([other(1), essay(), short("", "x"), other(2)]), { findings: [], skipped: [2, 3] });
});

test("the same question with different keys is a conflict", () => {
  const options = ["Астана", "Алматы", "Шымкент"];
  assert.deepEqual(found([choice("Столица Казахстана?", options), choice("Столица Казахстана?", [...options].reverse(), "Алматы")]), [["conflict", [1, 2]]]);
  assert.deepEqual(found([claim("Вода кипит при 100 °C", "Верно"), claim("Вода кипит при 100 °C.", "Неверно")]), [["conflict", [1, 2]]]);
  // A free answer may be right in two wordings.
  silent(short("Столица Казахстана?", "Астана"), short("Столица Казахстана?", "г. Астана"));
});

test("questions that only look alike raise no alarm", () => {
  silent(short("Вычислите: 12 + 8", "20"), short("Вычислите: 13 + 7", "20"), short("Вычислите: 25 - 5", "20"), short("Вычислите: 5 - 25", "-20"));
  silent(short("Вычислите 2 + 8", "10"), short("Вычислите 2 · 5", "10"), short("Вычислите 20 : 2", "10"), short("Вычислите 20 - 2", "18"));
  silent(short("Решите $x+1=3$", "2"), short("Решите $x+2=4$", "2"), short("Решите $x-1=1$", "2"), short("Найдите $\\frac{4}{2}$", "2"), short("Найдите $\\frac{6}{3}$", "2"));
  silent(short("У Асана 3 алма, у Болата 5. Сколько всего?", "8"), short("У Асана 2 алма, у Болата 6. Сколько всего?", "8"));
  silent(short("Асанда 3 алма бар, тағы 5 алма берді. Барлығы неше алма?", "8"), short("Асанда 4 алма бар, тағы 4 алма берді. Барлығы неше алма?", "8"));
  silent(choice("Столица Казахстана?", ["Астана", "Ташкент", "Бишкек"]), choice("Столица Узбекистана?", ["Ташкент", "Астана", "Бишкек"]), choice("Столица Кыргызстана?", ["Бишкек", "Астана", "Ташкент"]));
  silent(short("Қазақстанның астанасы?", "Астана"), short("Өзбекстанның астанасы?", "Ташкент"));
  // The right answer is the same, the question is not.
  silent(short("Какая часть речи слово бежать?", "глагол"), short("Какая часть речи слово бегать?", "глагол"), short("Корень слова вода", "вод"), short("Корень слова водка", "вод"));
  silent(short("Қалам сөзі қай сөз табына жатады?", "зат есім"), short("Қала сөзі қай сөз табына жатады?", "зат есім"));
  silent(short("В каком городе родился Абай Кунанбаев?", "Семей"), short("В каком городе учился Абай Кунанбаев?", "Семей"));
  silent(short("Что выделяют растения на свету?", "кислород"), short("Что не выделяют растения ночью?", "кислород"));
  silent(short("Сторона AB треугольника ABC равна 5. Найдите AC", "5"), short("Сторона AB треугольника ABD равна 5. Найдите AD", "5"));
  silent(short("В каком веке жил автор, XVII или XVIII?", "не знаю"), short("В каком веке жил автор, XVIII или XVII?", "не знаю"));
  silent(claim("Солнце больше Земли", "Верно"), claim("Земля больше Луны", "Верно"), claim("Волк поймал зайца", "Неверно"), claim("Заяц поймал волка", "Неверно"));
  // The task is in the options.
  silent(choice("Найдите наибольшее число", ["9", "1", "2"]), choice("Найдите наибольшее число", ["9", "2", "3"]), choice("Қай сөз артық?", ["стол", "алма", "алмұрт"]), choice("Қай сөз артық?", ["стол", "қияр", "қызанақ"]));
  silent(choice("Выберите верное утверждение", ["Рыбы дышат жабрами", "Рыбы летают", "Рыбы поют"]), choice("Выберите верное утверждение", ["Птицы откладывают яйца", "Птицы рычат", "Птицы — рыбы"]));
  silent(problem("Путь за {t} с при {v} м/с?"), problem("Путь за {t} с при {v} м/с?", { variables: [{ name: "v", min: 20, max: 90, step: 1 }, { name: "t", min: 2, max: 9, step: 1 }] }));
});

const LONG = "потому что растения поглощают углекислый газ на свету";
// The right answer moves from place to place, so that only the length is noticed.
const placed = (i, right, wrong = ["из-за воды", "из-за почвы", "из-за ветра"]) => choice(`Тема ${i}: причина явления`, [...wrong.slice(0, i % 4), right, ...wrong.slice(i % 4)], right);

test("a right answer that is clearly the longest is reported only as a pattern", () => {
  const tell = (long, short) => found([...Array.from({ length: long }, (_, i) => placed(i, `${LONG} ${i}`)), ...Array.from({ length: short }, (_, i) => placed(long + i, `из-за ${i}`))]);
  assert.deepEqual(tell(4, 4), [["longest", [1, 2, 3, 4]]]);
  assert.deepEqual(tell(3, 0), []);
  assert.deepEqual(tell(4, 5), []);
  // A few characters more, numbers and short names give nothing away.
  silent(...Array.from({ length: 8 }, (_, i) => placed(i, `из-за ветров ${i}`)));
  silent(...Array.from({ length: 8 }, (_, i) => placed(i, "1000", ["1", "20", "300"])));
  // A formula is as long as it looks, not as its source.
  silent(...Array.from({ length: 8 }, (_, i) => placed(i, "$\\frac{\\sqrt{2}}{\\sqrt{3}}$", ["1", "2", "3"])));
  silent(...Array.from({ length: 8 }, (_, i) => placed(i, LONG, [`${LONG} и днём`, "нет", "да"])));
});

test("the place of the right answer is reported only when it is mostly one", () => {
  const at = (places) => checkTest(places.map((place, i) => { const wrong = ["б", "в", "г"]; return choice(`Тема ${i}`, [...wrong.slice(0, place), "а", ...wrong.slice(place)], "а"); })).findings.map(({ numbers, total, place }) => [numbers.length, total, place]);
  assert.deepEqual(at([0, 0, 0, 0, 0]), [[5, 5, 0]]);
  assert.deepEqual(at([2, 2, 2, 1, 2, 2, 0, 2]), [[6, 8, 2]]);
  assert.deepEqual(at([0, 0, 0, 0]), []);
  assert.deepEqual(at([0, 0, 0, 0, 0, 1, 2, 3]), []);
  assert.deepEqual(at([...Array(9).fill(1), 0, 0, 2, 2, 3, 3]), [[9, 15, 1]]);
  assert.deepEqual(at([...Array(8).fill(1), 0, 0, 0, 2, 2, 3, 3]), []);
  // True or false and two options have no place to speak of.
  silent(...Array.from({ length: 6 }, (_, i) => claim(`Утверждение ${i}`, "Верно")), ...Array.from({ length: 6 }, (_, i) => choice(`Тема ${i}`, ["да", "нет"])));
});

test("missing explanations and topics are counted among the checked questions", () => {
  const { findings, skipped } = checkTest([other(1), { ...other(2), explanation: "  " }, { ...other(3), skill_tag: "", explanation: undefined }, { ...essay(), explanation: "" }]);
  assert.deepEqual(findings, [{ kind: "explanation", numbers: [2, 3], total: 3 }, { kind: "topic", numbers: [3], total: 3 }]);
  assert.deepEqual(skipped, [4]);
});

test("there is nothing to check in a written work or a single question", () => {
  const dictation = { ...base(), type: "dictation", dictation_mode: "dictation", question: "Напишите", correct_answer: "Кот спит." };
  for (const questions of [[], [essay()], [dictation, essay()], [other(1)], [other(1), dictation]]) assert.equal(canCheck(questions), false);
  assert.equal(canCheck([other(1), short("", "")]), true);
  // A question cleared while it is rewritten does not close the panel.
  assert.deepEqual(checkTest([other(1), short("", "")]), { findings: [], skipped: [2] });
});

test("letter case that carries the meaning tells questions apart, a capital at the start does not", () => {
  for (const [a, b] of [["CO", "Co"], ["СО", "Со"], ["Mg", "mg"], ["NO", "No"], ["CO2", "Co2"]]) {
    silent(short(`Что обозначает ${a}?`, "вещество"), short(`Что обозначает ${b}?`, "вещество"));
    silent(short(`${a} деген не?`, "зат"), short(`${b} деген не?`, "зат"));
    silent(choice("Что это за запись?", ["Вещество", "Металл", "Единица"]), choice(`Запись ${a}`, ["Вещество", "Металл"]), choice(`Запись ${b}`, ["Вещество", "Металл"], "Металл"));
  }
  silent(short("Переведите 1 МВт в ватты", "не знаю"), short("Переведите 1 мВт в ватты", "не знаю"));
  silent(short("1 МВт неше ватт", "көп"), short("1 мВт неше ватт", "көп"));
  silent(claim("В печени много витамина А", "Верно"), claim("В печени много витамина а", "Неверно"));
  // In the options and the answers too.
  silent(choice("Выберите обозначение магния", ["Mg", "Na", "Fe"]), choice("Выберите обозначение магния", ["mg", "Na", "Fe"]));
  silent(choice("Какая мощность больше?", ["1 МВт", "1 кВт", "1 Вт"]), choice("Какая мощность больше?", ["1 мВт", "1 кВт", "1 Вт"], "1 кВт"));
  // Ordinary capitals.
  same(short("В каком городе находится Байтерек?", "Астана"), short("в каком городе находится байтерек", "астана"));
  same(short("Столица страны? Назовите её.", "Астана"), short("столица страны? назовите ее", "Астана"));
  same(short("ҚАЗАҚСТАННЫҢ астанасы қай қала?", "Астана"), short("Қазақстанның астанасы қай қала?", "Астана"));
  same(short("Is the Sun a star?", "Yes it is"), short("is the sun a star", "yes it is"));
  same(short("Что обозначает формула CO?", "Угарный газ"), short("что обозначает формула CO", "угарный газ"));
  assert.deepEqual(found([choice("Формула CO", ["Газ", "Металл", "Соль"]), choice("формула CO?", ["газ", "металл", "соль"], "металл")]), [["conflict", [1, 2]]]);
});

test("old rows with empty or broken fields do not stop the check", () => {
  const odd = (extra) => short(`Термин ${++count}`, `ответ ${count}`, extra);
  const { findings } = checkTest([odd({ options: null, items: null, pairs: null }), odd({ options: [null, 5], skill_tag: 7 }), odd({ options: "abc", skill_tag: null, explanation: { a: 1 } }), choice("Выбор", ["а", "б", "в"], "а", { items: null, pairs: null, correct_answers: null, explanation: 5 })]);
  assert.deepEqual(findings.map(({ kind, numbers }) => [kind, numbers]), [["explanation", [3, 4]], ["topic", [2, 3]]]);
  assert.deepEqual(checkTest([choice("Выбор", null, "а"), { ...base(), type: "ordering", question: "Порядок", items: null, options: null, correct_answer: "" }]), { findings: [], skipped: [1, 2] });
});

test("the demo tests, written by people, raise no alarm about answers", () => {
  for (const locale of ["ru", "kk", "en"]) assert.deepEqual(found(demoVariant(locale).questions).filter(([kind]) => kind !== "topic" && kind !== "explanation"), [], locale);
});

test("the remarks read right in every language", () => {
  assert.deepEqual([1, 3, 5].map((n) => dictionaries.ru.check.found(n, "Вариант A")), ["Вариант A: 1 замечание", "Вариант A: 3 замечания", "Вариант A: 5 замечаний"]);
  assert.match(dictionaries.ru.check.skipped("2", false), /^Вопрос № 2 проверен только на буквы из другого алфавита:/);
  assert.match(dictionaries.kk.check.skipped("2, 4", true), /^2, 4-сұрақтардан тек басқа әліпбидің әріптері ізделді:/);
  assert.match(dictionaries.en.check.found(1, "Variant A"), /1 remark$/);
});
