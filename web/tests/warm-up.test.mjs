import test from "node:test";
import assert from "node:assert/strict";
import { classTopics } from "../lib/class-topics.ts";
import { missesMaterial } from "../lib/missing-material.ts";
import { WARM_UP_SIZE, WARM_UP_TESTS, warmUpSets, warmUpTests } from "../lib/warm-up.ts";

const ask = (id, skill_tag, question = `${skill_tag} ${id}?`, extra = {}) => ({ id, type: "short_answer", question, correct_answer: "4", explanation: "", skill_tag, ...extra });
const paper = (id, ...variants) => ({ id, variants: Object.fromEntries(variants.map((questions, i) => [`Variant ${"ABCD"[i]}`, { title: "", instructions: "", questions }])) });
const topic = (name, ...hard) => ({ name, hard });
const texts = (sets) => sets.map((set) => set.map(({ question }) => question.question));

test("topics take turns, weakest first, and the questions the class lost most on come first", () => {
  const topics = [topic("Дроби", ["t1", "b"], ["t2", "x"], ["t1", "a"]), topic("Углы", ["t1", "u"])];
  const tests = [paper("t1", [ask("a", "Дроби"), ask("b", "дроби."), ask("new", "Дроби"), ask("u", "Углы"), ask("z", "Другая тема")]), paper("t2", [ask("x", "Дроби", "x?"), ask("b", "Дроби", "другой b?")])];
  const sets = warmUpSets(topics, tests);
  assert.deepEqual(texts(sets), [["дроби. b?", "Углы u?", "x?", "Дроби a?", "Дроби new?"], ["другой b?"]]);
  assert.deepEqual(sets[0].map(({ number, topic }) => [number, topic]).slice(0, 2), [[1, "Дроби"], [2, "Углы"]], "numbered anew, with the topic as the class card names it");
  assert.deepEqual(warmUpSets(topics, tests), sets, "the order is stable");
});

test("five at a time over different topics, the rest as other questions", () => {
  const names = ["A", "B", "C", "D", "E", "F"];
  const sets = warmUpSets(names.map((name) => topic(name)), [paper("t1", names.flatMap((name) => [ask(`${name}1`, name), ask(`${name}2`, name)]))]);
  assert.deepEqual(sets.map((set) => set.map(({ question }) => question.id)), [["A1", "B1", "C1", "D1", "E1"], ["F1", "A2", "B2", "C2", "D2"], ["E2", "F2"]]);
  assert.equal(sets[0].length, WARM_UP_SIZE);
});

test("the same question in several variants and tests appears once", () => {
  const choice = (id, options) => ask(id, "Дроби", "2 + 2?", { type: "multiple_choice", options });
  const problem = (id) => ask(id, "Дроби", "{a} + 1?", { type: "problem", correct_answer: "", formula: "a+1", variables: [{ name: "a", min: 1, max: 90 }] });
  const sets = warmUpSets([topic("Дроби")], [paper("t1", [choice("1", ["3", "4"]), problem("2")], [choice("9", ["4", "3"])]), paper("t2", [choice("5", ["3", "4"]), problem("7")])]);
  assert.deepEqual(sets.flat().map(({ question }) => question.id), ["1", "2"]);
  assert.match(sets[0][1].question.question, /^\d+ \+ 1\?$/, "a problem gets its example numbers");
});

test("written works, unfinished questions and those about something that is not on the board stay off", () => {
  const questions = [
    ask("essay", "Т", "Моё лето", { type: "essay", criteria: [{ name: "С", points: 5 }] }), ask("dictation", "Т", "Пишите", { type: "dictation", dictation_mode: "dictation", correct_answer: "Кот спит." }),
    ask("empty", "Т", " "), ask("options", "Т", "?", { type: "multiple_choice", options: ["1"] }), null,
    ask("picture", "Т", "Что изображено на рисунке?"), ask("leans", "Т", "В предыдущем задании найден x. Чему равен 2x?"), ask("good", "Т", "2 + 2?"),
  ];
  assert.deepEqual(texts(warmUpSets([topic("Т")], [paper("t1", questions)])), [["2 + 2?"]]);
});

const long = "длинный отрывок ".repeat(20);
const MISSING = [
  "Мәтіннің негізгі ойы қандай?", "Какова основная мысль текста?", "Определите тему текста.", "Суретті сипаттаңыз", "Чему равен угол ABC на чертеже?", "Используя график, найдите f(2)",
  "Прочитайте стихотворение и назовите автора.", "What does the diagram below show?", "Using the graph, find y", "What is the main idea of the passage?",
  "Что по тексту сделал Абай?", "Прочитайте отрывок. Кто автор?", "Прочитайте текст: «Кот спит». Кто спит?", "Что изображено на рисунке?", "Рассмотрите рисунок 2.", "Найдите по данной таблице сумму", "Сколько учеников указано в таблице?",
  "Рассмотрите схему. Что это?", "По графику функции y = f(x) найдите нули", "Какая страна отмечена на карте цифрой 1?", "Кто главный герой рассказа?", "Определите по приведённому чертежу длину AB",
  "Мәтін бойынша кім келді?", "Суретте не бейнеленген?", "1-суреттегі бұрышты табыңыз", "Кестені қарап, жауап беріңіз", "Диаграмма бойынша ең үлкен мәнді табыңыз", "Төмендегі сызбадан бұрышты табыңыз", "Картадан Алматыны көрсетіңіз", "График бойынша жылдамдықты табыңыз", "Әңгіменің басты кейіпкері кім?", "Өлеңді оқып, ұйқасын табыңыз", "Үзіндіні оқыңыз",
  "According to the text, who came?", "Look at the picture. What is it?", "What is shown in the figure?", "Who is the hero of the story?",
  `${long} Что изображено на рисунке?`, `${long} Суретті сипаттаңыз`, `${long} Using the graph, find y`,
  "В предыдущем задании найден x. Чему равен 2x?", "Подставьте ответ из вопроса 3", "Алдыңғы тапсырмадағы x нешеге тең?", "3-сұрақтың жауабын екіге көбейтіңіз", "Use the previous answer", "Take the result of question 3",
  "Используя ответ из вопроса 3, найдите y", "Сложите числа из 2-го задания", "3-сұрақтың жауабын пайдаланып, y-ті табыңыз", "Алдыңғы тапсырмада табылған санды екі еселеңіз", "Using your answer to the previous question, find y", "Double the number in question 3",
  "Какова площадь закрашенной фигуры?", "Боялған фигураның ауданын табыңыз", "What is the area of the shaded region?", "Озаглавьте текст.", "Пользуясь картой, назовите столицу Франции", "Какое средство выразительности использовано в приведенных строках?",
];
const COMPLETE = [
  "В каком текстовом редакторе можно вставить формулу?", "Что можно сделать в текстовом процессоре?", "Какие ткани делают в текстильной промышленности?", "Что изучают в схемотехнике?", "Что выставляют в картинной галерее?", "Найдите 7 · 8 по таблице умножения", "What happens in the map function of Python?",
  "Что такое текст?", "Контекст — это что?", "Какая программа служит для набора текста?", "Мәтін дегеніміз не?", "Қай бағдарлама мәтіндік редактор болып табылады?", "Сурет салуды ұнататын суретші кім?", "Көбейту кестесі бойынша 7 · 8 нешеге тең?",
  "График функции y = 2x — это прямая?", "Какая точка лежит на графике функции y = 2x?", "Какой элемент стоит первым в периодической таблице?", "Кто написал картину «Девятый вал»?", "Кто автор стихотворения «Парус»?", "Что такое контурная карта?", "Столица Казахстана?", "Сколько будет 15% от 200?", "Қазақстанның астанасы қай қала?",
  "Solve the equation 2x = 6", "Which element is first in the periodic table?", "Who wrote the poem 'If'?", "Which program is a text editor?", `По тексту: ${long}`,
  "Решите задачу: 2x + 3 = 7", "Выполните задание: 25 · 4", "Тапсырма: 48 : 6 есептеңіз", "Ученик выполнил 8 заданий из 10. Сколько это процентов?", "Оқушы 10 тапсырманың 8-ін орындады. Бұл неше пайыз?", "В тесте 20 вопросов. Ученик ответил верно на 15. Сколько это процентов?",
  "Каждый член прогрессии на 3 больше предыдущего. Найдите пятый член, если первый равен 2.", "Each term is 3 more than the previous term. Find the fifth term.", "Как изменить цвет текста в Word?", "Закрашено 3 клетки из 8. Какая это часть?",
];
test("questions that point at a text, a picture or another question are recognised, others are not", () => {
  assert.deepEqual(MISSING.filter((question) => !missesMaterial(question)), [], "must be skipped");
  assert.deepEqual(COMPLETE.filter(missesMaterial), [], "must stay");
});

test("a very long question is checked at once", () => {
  const started = performance.now();
  for (const part of ["на ", "в а ", "the a ", "а", " ", "использу", "мәтін "]) missesMaterial(part.repeat(20000 / part.length));
  assert.ok(performance.now() - started < 1000);
});

test("deleted, emptied and relabelled tests give nothing and break nothing", () => {
  const topics = [topic("Дроби", ["gone", "a"], ["t1", "a"])];
  for (const tests of [[], [{ id: "t1", variants: null }], [{ id: "t1", variants: { A: null, B: {}, C: { questions: [] } } }], [paper("t1", [ask("a", "Новая тема"), ask("b", undefined)])]]) {
    assert.deepEqual(warmUpSets(topics, tests), []);
  }
});

test("only a few tests are loaded, those of the weakest topics first", () => {
  const many = Array.from({ length: 20 }, (_, i) => [`t${i}`, "a"]);
  assert.deepEqual(warmUpTests([topic("A", ["x", "1"], ["x", "2"], ["y", "1"]), topic("B", ["y", "3"], ["z", "1"]), { name: "C" }]), ["x", "y", "z"]);
  assert.equal(warmUpTests([topic("A", ...many)]).length, WARM_UP_TESTS);
  assert.deepEqual(warmUpTests([]), []);
});

test("the class topics name the questions behind the points lost, without students and dictations", () => {
  const members = [1, 2, 3].map((n) => ({ email: `s${n}@school.kz`, student_id: `s${n}`, full_name: `Ученик ${n}` }));
  const row = (id, score, extra) => ({ id, skill_tag: "Дроби", score, ...extra });
  const works = members.map(({ student_id }, i) => ({
    test_id: "t1", student_id, percentage: 50, submitted_at: "2026-09-01T08:00:00Z", manually_reviewed_by: null, per_question_scoring: null,
    per_question: [row("easy", 1), row("half", i ? 1 : 0), row("hard", 0), row("dictation", 0, { dictation: {} }), ...(i ? [] : [row("once", 0), row("once2", 0)])],
  }));
  const [{ hard }] = classTopics(members, works).topics;
  assert.deepEqual(hard, [["t1", "hard"], ["t1", "half"], ["t1", "once"], ["t1", "once2"], ["t1", "easy"]]);
});
