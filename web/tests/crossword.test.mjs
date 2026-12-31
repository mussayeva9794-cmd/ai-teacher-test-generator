import test from "node:test";
import assert from "node:assert/strict";
import { MAX_SIDE, buildCrossword, crosswordWords } from "../lib/crossword.ts";

const q = (type, question, correct_answer, extra = {}) => ({ id: question, type, question, correct_answer, explanation: "", skill_tag: "", ...extra });
const wordsOf = (...variants) => crosswordWords(Object.fromEntries(variants.map((questions, i) => [`V${i}`, { title: "", instructions: "", questions }])));
const ticked = (...variants) => wordsOf(...variants).filter(({ unsure }) => !unsure).map(({ word }) => word);
const answers = (...variants) => wordsOf(...variants).map(({ word }) => word);
const items = (words) => words.map((word) => ({ word, clue: `clue ${word}` }));

/** Reads the finished grid as a person would and compares it with the list of placed words. */
function check(words) {
  const result = buildCrossword(items(words));
  const { rows, cols, placed, left } = result;
  assert.ok(rows <= MAX_SIDE && cols <= MAX_SIDE);
  assert.deepEqual([...placed.map(({ word }) => word), ...left].sort(), [...words].sort(), "every word is placed or reported");
  const grid = Array.from({ length: rows }, () => Array(cols).fill(""));
  for (const { word, row, col, down, clue } of placed) {
    assert.equal(clue, `clue ${word}`);
    [...word].forEach((letter, i) => {
      const [y, x] = down ? [row + i, col] : [row, col + i];
      assert.ok(y >= 0 && x >= 0 && y < rows && x < cols, "inside the grid");
      assert.ok(!grid[y][x] || grid[y][x] === letter, "crossings agree");
      grid[y][x] = letter;
    });
  }
  const runs = [];
  let number = 0;
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < cols; x += 1) {
    if (!grid[y][x]) continue;
    const across = !grid[y][x - 1] && Boolean(grid[y][x + 1]);
    const down = !grid[y - 1]?.[x] && Boolean(grid[y + 1]?.[x]);
    if (across || down) number += 1;
    if (across) { let word = ""; for (let i = x; grid[y][i]; i += 1) word += grid[y][i]; runs.push(`${number} across ${y} ${x} ${word}`); }
    if (down) { let word = ""; for (let i = y; grid[i]?.[x]; i += 1) word += grid[i][x]; runs.push(`${number} down ${y} ${x} ${word}`); }
  }
  assert.deepEqual(placed.map((p) => `${p.number} ${p.down ? "down" : "across"} ${p.row} ${p.col} ${p.word}`).sort(), runs.sort(), "the runs of letters are exactly the placed words");
  if (placed.length) {
    // The frame is tight and all words hang together.
    assert.ok(grid[0].some(Boolean) && grid.at(-1).some(Boolean) && grid.some((row) => row[0]) && grid.some((row) => row.at(-1)));
    const start = grid.flatMap((row, y) => row.flatMap((letter, x) => letter ? [[y, x]] : []));
    const seen = new Set([start[0].join()]); const queue = [start[0]];
    while (queue.length) { const [y, x] = queue.pop(); for (const [a, b] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]]) if (grid[a]?.[b] && !seen.has(`${a},${b}`)) { seen.add(`${a},${b}`); queue.push([a, b]); } }
    assert.equal(seen.size, start.length, "one connected grid");
  }
  return result;
}

function random(seed) { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function randomWords(next, count, alphabet) {
  const words = new Set();
  while (words.size < count) words.add(Array.from({ length: 3 + Math.floor(next() * 12) }, () => alphabet[Math.floor(next() * alphabet.length)]).join(""));
  return [...words];
}

test("over many random word sets the grid holds only the placed words, rightly numbered", () => {
  for (let seed = 1; seed <= 250; seed += 1) {
    const next = random(seed);
    // Few letters give many tempting wrong neighbours; many letters give words without a crossing.
    const alphabet = ["АБВ", "ОАЕИНТСР", "АӘБГҒДЕЖЗИКҚЛМНҢОӨПРСТУҰҮҺІ", "ABCDEFGHIKLMNOPRSTU"][seed % 4];
    check(randomWords(next, 1 + Math.floor(next() * 25), alphabet));
  }
});

test("words inside other words, and words that begin alike, never overlap in one line", () => {
  check(["КОТ", "КОТЛЕТА", "ТОК", "ЛЕТО", "АТОМ", "ТОМ", "КОТЁЛ"]);
  check(["ААА", "АААА", "ААААА", "АААААА"]);
});

test("the same words give the same crossword in whatever order they come", () => {
  const words = ["ФОТОСИНТЕЗ", "ХЛОРОФИЛЛ", "КЛЕТКА", "ЯДРО", "ТКАНЬ", "КОРЕНЬ", "СТЕБЕЛЬ", "ЛИСТ", "ЦВЕТОК", "ПЛОД"];
  const first = check(words);
  assert.deepEqual(first.left, []);
  assert.deepEqual(buildCrossword(items(words)), first);
  assert.deepEqual(buildCrossword(items([...words].reverse())), first);
});

test("a Latin letter never crosses a Cyrillic one that looks the same", () => {
  // AOPEC in Latin, the others in Cyrillic: alike on paper, different characters.
  const { placed, left } = check(["АРКА", "КАРТА", "РОСА", "СОРТ", "ТОРТ", "AOPEC"]);
  assert.equal(placed.length, 5);
  assert.deepEqual(left, ["AOPEC"]);
});

test("no words, one word and words without common letters are handled", () => {
  assert.deepEqual(buildCrossword([]), { rows: 0, cols: 0, placed: [], left: [] });
  assert.deepEqual(check(["ДОМ"]).left, []);
  assert.equal(check(["ДОМ", "ЛИПА"]).left.length, 1);
});

test("forty and two hundred words stay quick", () => {
  for (const [count, limit] of [[40, 400], [200, 3000]]) {
    const words = randomWords(random(count), count, "ОАЕИНТСРВЛКМДПУ");
    buildCrossword(items(words));
    const started = performance.now();
    const { placed } = buildCrossword(items(words));
    const spent = performance.now() - started;
    if (process.env.CROSSWORD_TIMING) console.log(count, placed.length, spent);
    // Far above the usual time, so that a busy machine does not fail the test.
    assert.ok(spent < limit, `${count} words took ${spent} ms`);
  }
});

test("one-word answers of short-answer and single-choice questions are used, in Russian, Kazakh and Latin", () => {
  assert.deepEqual(wordsOf([
    q("short_answer", "Процесс питания  растений\nна свету?", " Фотосинтез. "),
    q("multiple_choice", "Қазақстанның астанасы қай қала?", "Астана", { options: ["Астана", "Алматы"] }),
    q("short_answer", "Өсімдіктің жер астындағы мүшесі", "Тамыр"),
    q("short_answer", "Құрттан көбелекке дейінгі саты", "Қуыршақ"),
    q("short_answer", "The capital of France", "Paris"),
    q("short_answer", "Дерево с иголками", "Ёлка"),
  ]).map(({ word, clue, unsure }) => { assert.equal(unsure, false, clue); return { word, clue }; }), [
    { word: "ФОТОСИНТЕЗ", clue: "Процесс питания растений на свету?" }, { word: "АСТАНА", clue: "Қазақстанның астанасы қай қала?" },
    { word: "ТАМЫР", clue: "Өсімдіктің жер астындағы мүшесі" }, { word: "ҚУЫРШАҚ", clue: "Құрттан көбелекке дейінгі саты" },
    { word: "PARIS", clue: "The capital of France" }, { word: "ЁЛКА", clue: "Дерево с иголками" },
  ]);
});

test("other answers and other question types are not words for the grid", () => {
  for (const answer of ["", "Да", "два слова", "H2O", "1991", "бледно-жёлтый", "$x$", "Рентгеноструктурный", "кoт" /* Latin o */, "naïve"]) assert.deepEqual(answers([q("short_answer", "Вопрос?", answer)]), [], answer);
  for (const type of ["true_false", "dictation", "essay", "problem", "multiple_select", "matching", "ordering"]) assert.deepEqual(answers([q(type, "Вопрос?", "Верно")]), [], type);
});

test("the same answer or the same question in another variant comes once", () => {
  assert.deepEqual(answers(
    [q("short_answer", "Спутник Земли?", "Луна"), q("short_answer", "Звезда нашей системы?", "Солнце")],
    [q("multiple_choice", "Что вызывает приливы?", "луна"), q("short_answer", "Звезда  нашей системы?", "Светило"), q("short_answer", "Красная планета?", "Марс")],
  ), ["ЛУНА", "СОЛНЦЕ", "МАРС"]);
});

test("a question that seems to need its options, a picture or a text is listed, but not ticked", () => {
  for (const question of [
    "Что из перечисленного является металлом?", "Какой из этих элементов — газ?", "Выберите глагол", "Найдите лишнее слово", "Что не является планетой?", "Какая планета изображена на рисунке?", "Какой город на фото?",
    "Кто главный герой в этом тексте?", "Среди приведённых слов найдите наречие", "Кто из русских поэтов написал «Бородино»?", "Төмендегі сөздердің қайсысы зат есім?", "Қайсысы металл емес?", "Бұл металл емес, газ", "Суретте қандай жануар бейнеленген?", "Суреттегі құс", "Мәтіндегі басты кейіпкер кім?",
    "Which of the following is a metal?", "Choose the verb", "What animal is shown here?", "Who is speaking in the text?",
  ]) assert.deepEqual(wordsOf([q("multiple_choice", question, "Железо")]), [{ word: "ЖЕЛЕЗО", clue: question, unsure: true }], question);
});

test("words that only look like such signs do not take the tick away", () => {
  for (const question of [
    "Су буға немесе мұзға айналатын құбылыстың аты", "Что влияет на фотосинтез сильнее всего?", "Опыты по фотосинтезу ставил этот учёный", "Автор суреттеген кейіпкер кім?",
    "График линейной функции — это ...", "Кто создал периодическую таблицу?", "Столица, стоящая на реке Есиль", "Қай ғалым кестені құрастырды?", "Who wrote Hamlet?", "The author of natural selection", "A word in the textbook title",
  ]) assert.deepEqual(ticked([q("short_answer", question, "Железо")]), ["ЖЕЛЕЗО"], question);
});

test("a formula, an empty question or a question with its own answer is left out", () => {
  for (const question of ["Как называется $a^2$?", "Чему равен √x?", "", "Что тяжелее: железо или вата?"]) assert.deepEqual(answers([q("short_answer", question, "Железо")]), [], question);
  assert.deepEqual(answers([q("short_answer", "Елка или сосна?", "Ёлка"), q("short_answer", "Что такое ёлка?", "Елка")]), []);
});

test("ё and е are the same answer, and a clear question is preferred to an unsure one", () => {
  assert.deepEqual(answers([q("short_answer", "Дерево с иголками", "Ёлка")], [q("short_answer", "Новогоднее дерево", "Елка")]), ["ЁЛКА"]);
  assert.deepEqual(answers([q("short_answer", "Чем кормят телёнка?", "Молоко")], [q("short_answer", "Чем кормят теленка?", "Трава")]), ["МОЛОКО"]);
  assert.deepEqual(wordsOf([q("multiple_choice", "Что из этого металл?", "Железо"), q("short_answer", "Спутник Земли?", "Луна")], [q("short_answer", "Металл с символом Fe", "Железо")]), [
    { word: "ЛУНА", clue: "Спутник Земли?", unsure: false }, { word: "ЖЕЛЕЗО", clue: "Металл с символом Fe", unsure: false }]);
});

test("a Latin i in a Kazakh word becomes the Kazakh letter, and stays Latin in a Latin word", () => {
  const [kazakh, latin] = answers([q("short_answer", "Оқу нәтижесі", "бiлiм"), q("short_answer", "Capital of France", "Paris")]);
  assert.equal(kazakh, "Б\u0406Л\u0406М");
  assert.equal(latin, "PARIS");
});

test("malformed stored data gives fewer words, not an error", () => {
  const good = q("short_answer", "Спутник Земли?", "Луна");
  assert.deepEqual(answers([null, {}, q("short_answer", "Вопрос?", null), q("short_answer", "Вопрос?", undefined), q("short_answer", null, "Солнце"), q("multiple_choice", undefined, "Марс"), q("short_answer", "Вопрос?", 42), good]), ["ЛУНА"]);
  assert.deepEqual(crosswordWords({ A: {}, B: null, C: { questions: null }, D: { questions: [good] } }).map(({ word }) => word), ["ЛУНА"]);
  for (const variants of [null, undefined, {}]) assert.deepEqual(crosswordWords(variants), []);
});
