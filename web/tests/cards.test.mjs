import test from "node:test";
import assert from "node:assert/strict";
import { CARD_ROWS, breakable, cardPages, fitCards, questionCards } from "../lib/cards.ts";
import { correctLabel, matchChoices } from "../lib/print-sheet.ts";
import { withProblemNumbers } from "../lib/problem.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const q = (type, question, extra = {}) => ({ id: question, type, question, correct_answer: "", explanation: "", skill_tag: "", ...extra });
const make = (...questions) => questionCards(questions, "Variant A", dictionaries.ru);
const small = { rows: 4, sizes: [5.6, 5.6] };
/** Pages as rows of two places: "3" is a question, "-3" its answer, "" an empty place. */
const layout = (fits, fold) => cardPages(fits, fold).map(({ faces }) => Array.from({ length: faces.length / 2 }, (_, row) => faces.slice(row * 2, row * 2 + 2).map(face => face ? `${face.back ? "-" : ""}${face.card + 1}` : "")));

test("choice questions carry their options, and the back names the right ones with their letters", () => {
  const { cards } = make(
    q("multiple_choice", "2 + 2?", { options: ["3", "4"], correct_answer: "4" }),
    q("multiple_select", "Чётные?", { options: ["1", "2", "4"], correct_answers: ["2", "4"] }),
    q("true_false", "Земля круглая", { options: ["Верно", "Неверно"], correct_answer: "Верно" }),
    q("short_answer", "Столица Казахстана", { correct_answer: "Астана" }),
  );
  assert.deepEqual(cards[0], { number: "1", question: "2 + 2?", lines: ["А) 3", "Б) 4"], answer: ["Б) 4"] });
  assert.deepEqual(cards[1], { number: "2", note: "Выберите все правильные ответы.", question: "Чётные?", lines: ["А) 1", "Б) 2", "В) 4"], answer: ["Б) 2; В) 4"] });
  assert.deepEqual(cards[2], { number: "3", question: "Земля круглая", lines: ["Верно / Неверно"], answer: ["Верно"] });
  assert.deepEqual(cards[3], { number: "4", question: "Столица Казахстана", lines: [], answer: ["Астана"] });
});

test("each matching pair is a card of its own with all the choices, and ordering is shown mixed with the right order on the back", () => {
  const matching = q("matching", "Установите соответствие.", { pairs: [{ left: "Италия", right: "Рим" }, { left: "Франция", right: "Париж" }, { left: "Япония", right: "Токио" }] });
  const { cards } = make(
    matching,
    q("ordering", "Этапы", { items: ["яйцо", "личинка", "куколка"] }),
  );
  // The same choices in the order of the printed test on every front; the back has the letter they have there.
  const pair = { note: "Установите соответствие.", lines: ["А) Париж", "Б) Рим", "В) Токио"] };
  assert.deepEqual(cards.slice(0, 3), [
    { ...pair, number: "1.1", question: "Италия", answer: ["Б) Рим"] },
    { ...pair, number: "1.2", question: "Франция", answer: ["А) Париж"] },
    { ...pair, number: "1.3", question: "Япония", answer: ["В) Токио"] },
  ]);
  assert.deepEqual(matchChoices(matching).map((choice, i) => `${"АБВ"[i]}) ${choice}`), pair.lines);
  const { lines, answer } = cards[3];
  assert.notDeepEqual(lines.map(line => line.slice(3)), ["яйцо", "личинка", "куколка"]);
  assert.deepEqual(answer.map(line => line.slice(6)), ["яйцо", "личинка", "куколка"]);
  for (const line of answer) assert.ok(lines.includes(line.slice(3)), "the letters agree with the front");
});

test("a problem has the numbers of the printed test and its key", () => {
  const problem = q("problem", "Путь за {t} ч при {v} км/ч?", { variables: [{ name: "t", min: 2, max: 9 }, { name: "v", min: 40, max: 90 }], formula: "t * v", unit: "км" });
  const printed = withProblemNumbers({ title: "", instructions: "", questions: [problem] }, "print:Variant A").questions[0];
  assert.deepEqual(make(problem).cards, [{ number: "1", question: printed.question, lines: ["Единица: км"], answer: [correctLabel(printed, "")] }]);
  assert.doesNotMatch(printed.question, /[{}]/);
});

test("written works and unfinished questions are left out and counted apart; the others keep their numbers", () => {
  const result = make(
    q("essay", "Моя семья", { criteria: [{ name: "Содержание", points: 5 }] }),
    q("short_answer", "Без ответа"),
    q("short_answer", "2 + 2", { correct_answer: "4" }),
    q("dictation", "Диктант", { dictation_mode: "text", correct_answer: "Осень." }),
    q("multiple_choice", "Ответа нет среди вариантов", { options: ["1", "2"], correct_answer: "3" }),
  );
  assert.deepEqual(result.cards.map(card => card.number), ["3"]);
  assert.deepEqual([result.written, result.unfinished], [[1, 4], [2, 5]]);
  assert.deepEqual(make(), { cards: [], written: [], unfinished: [] });
});

test("two-sided: each answer is behind its question, also on a last sheet that is not full", () => {
  assert.deepEqual(layout(Array(8).fill(small), false), [[["1", "2"], ["3", "4"], ["5", "6"], ["7", "8"]], [["-2", "-1"], ["-4", "-3"], ["-6", "-5"], ["-8", "-7"]]]);
  assert.deepEqual(layout(Array(11).fill(small), false).slice(2), [[["9", "10"], ["11", ""]], [["-10", "-9"], ["", "-11"]]]);
  assert.deepEqual(layout([small], false), [[["1", ""]], [["", "-1"]]]);
  for (let count = 0; count <= 50; count += 1) {
    const pages = layout(Array.from({ length: count }, (_, i) => ({ ...small, rows: CARD_ROWS[i % 3] })), false);
    assert.equal(pages.length % 2, 0);
    const seen = [];
    for (let i = 0; i < pages.length; i += 2) pages[i].forEach(([left, right], row) => {
      // Turned over the long edge, the left place of the front has the right place of the back behind it.
      assert.deepEqual(pages[i + 1][row], [right && `-${right}`, left && `-${left}`]);
      seen.push(left, right);
    });
    assert.deepEqual(seen.filter(Boolean).map(Number).sort((a, b) => a - b), Array.from({ length: count }, (_, i) => i + 1));
  }
});

test("folded: the answer is beside its question, one card in a row", () => {
  assert.deepEqual(layout(Array(5).fill(small), true), [[["1", "-1"], ["2", "-2"], ["3", "-3"], ["4", "-4"]], [["5", "-5"]]]);
});

test("larger cards come on their own last sheets, and a card that fits nowhere is not printed", () => {
  const [half, whole] = [{ ...small, rows: 2 }, { ...small, rows: 1 }];
  assert.deepEqual(layout([whole, small, half, null, small], false), [[["2", "5"]], [["-5", "-2"]], [["3", ""]], [["", "-3"]], [["1", ""]], [["", "-1"]]]);
  assert.deepEqual(cardPages([whole, small, half], true).map(({ rows }) => rows), [4, 2, 1]);
});

test("letters get smaller step by step before the card gets larger; each side has its own size", () => {
  // The card needs this many rows' worth of height at the largest letters; less with the square of the letter size.
  const need = [[1, 1], [1.6, 1], [5, 1], [1, 9], [30, 1]];
  const fits = fitCards(need.length, (rows, size) => need.flat().map(n => n * (size / 5.6) ** 2 <= 4 / rows));
  assert.deepEqual(fits, [
    { rows: 4, sizes: [5.6, 5.6] }, // fits at once
    { rows: 4, sizes: [4.3, 5.6] }, // smaller letters, on the front only
    { rows: 2, sizes: [3.4, 5.6] }, // even the smallest letters need a card of double height
    { rows: 1, sizes: [5.6, 3.4] }, // the whole sheet, because of the back
    null,
  ]);
  assert.deepEqual(fitCards(0, () => []), []);
});

test("only a word too long for any card may be broken, and never a formula", () => {
  const text = `қанағаттандырылмағандықтарыңыздан $\\frac{${"a+b+".repeat(20)}c}{2}$ 5$`;
  assert.equal(breakable(text), text);
  assert.equal(breakable("ы".repeat(40)), ["ы".repeat(12), "ы".repeat(12), "ы".repeat(16)].join("\u00ad"));
});
