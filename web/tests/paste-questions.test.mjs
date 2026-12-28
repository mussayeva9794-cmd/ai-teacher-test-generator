import test from "node:test";
import assert from "node:assert/strict";
import { parsePastedQuestions } from "../lib/paste-questions.ts";

// Every block in order: "wording > correct answers" when taken, otherwise the reason.
const read = text => {
  const { questions, skipped } = parsePastedQuestions(text, 50);
  const result = questions.map(q => `${q.question} > ${(q.correct_answers ?? [q.correct_answer]).join("; ")}`);
  skipped.forEach(({ block, problem }) => result.splice(block - 1, 0, problem));
  return result.join(" | ");
};

test("supported layouts give the right key and untouched text", () => {
  for (const [text, expected] of [
    ["Тест\r\n\r\n1.\u00a0Где\tтеплее?\r\n*A)\u00a02*3\r\nB) -3\r\n2. Да?\r\n+а) да\r\nә) нет\r\n\r\nКто?\r\nА. Абай\r\nБ. Ким 1991 г. рожд.\r\nВ. Я\r\nОтвет: В", "few_options | Где теплее? > 2*3 | Да? > да | Кто? > Я"],
    ["1. q\n\nA) +5\n*B) -5", "q > -5"], ["q\nА) А. С. Пушкин\nВ) f(a, b)\nС) 3\nД) 4\nЖауабы: a, С.", "q > А. С. Пушкин; 3"], ["q\nA) +5\nB) 5\nAnswer: A", "q > +5"],
  ]) assert.equal(read(text), expected, text);
});

test("whatever can be read in two ways is reported, never taken with a wrong key or text", () => {
  const q3 = "1. q\n*A) 1\nB) 2\n2. w\nA) 1\n*B) 2\n3. e\nA) 1\nB) 2\nC) 3", key = "q > 1 | w > 2 | extra_line";
  for (const [text, expected] of [
    ...["\n\nОтветы: A, B, A", "\n\nЖауаптары: B, D", "\nОтветы: BA", "\n\nОтвет: B"].map(line => [q3 + line, key]), [`${q3}\nОтвет: A, B, A`, "q > 1 | w > 2 | answer_unclear"],
    ["1. q\nA) 3\tC) 5\nB) 4\tD) 6\nОтвет: B", "layout"], ["1. q\nA. 3 г. C. 5\nB. 4 г. D. 6\nОтвет: B", "layout"], ["1. q\nA) Алматы C. Астана\nB) Тараз D. Семей\nОтвет: B", "layout"],
    ["1. Где столица?\n*A) в Астане\nB) в самом большом городе юга,\nкоторый раньше был столицей\nСколько будет 2+2?\nA) 3\n*B) 4", "extra_line"], ["1. q\n*A) 1\nB) длинный\n\nхвост", "extra_line"],
    ["1. Сколько будет 2+2?\n1) 3\n2) 4\n3) 5\n4) 6\n\n5. Столица?\nA) Алматы\n*B) Астана", "few_options | few_options | few_options | few_options | few_options | extra_line"],
    ["1. q\n*A) 3\nB) 4   Ответ: B", "answer_unclear"], ["1. q Жауап: B\n*A) 3\nB) 4", "answer_unclear"], ["1. q\n*A) 3\nB) 4\nОтвет: B", "answer_unclear"],
    ["1. q\nA) *args\n*B) **kwargs\nC) self", "mark_unclear"], ["1. q\nA) Астана*\n*B) Алматы\nC) Шымкент", "mark_unclear"], ["1. q\nA) +5\nB) 7", "mark_unclear"], ["1. q\n+A) 5\n*B) 7", "mark_unclear"],
    ["1. q\nА) Пушкин\n*Б) Лермонтов\n\nВ. Маяковский — поэт. Назовите его поэму.", "extra_line"], ["1. q\nА. Пушкин\n*Б. Лермонтов\n\nВ. Маяковский — поэт.", "extra_line"], ["1. q\nА) 1\n*Б) 2\nВ. Маяковский", "layout"],
    ["1. Назовите столицу Казахстана.\n\nСколько будет 2+2?\nA) 3\n*B) 4", "few_options | extra_line"], ["1. q\n*A) 1\nB) 2\nУдачи!", "extra_line"], ["Вариант 1\n1) q\n*A) 1\nB) 2", "extra_line"],
    ["1. q\nА) 1\nБ) 2\nВ) 3\nОтвет: B", "answer_unclear"], ["1. q\nA) 1\nB) 2", "no_answer"], ["1. q\n*A) 1\nC) 2", "layout"], ["1. q\n*A) 1\nB) 1", "options_duplicate"],
    [`1. q\n${[..."ABCDEFG"].map(letter => `*${letter}) ${letter}`).join("\n")}`, "over_limit"],
  ]) {
    assert.equal(read(text), expected, text);
    // What is left for the teacher to fix stays unclear when it is read again.
    const left = parsePastedQuestions(text, 50).skipped.map(block => block.text).join("\n\n");
    assert.deepEqual(parsePastedQuestions(left, 50).questions, [], left);
  }
  assert.deepEqual(parsePastedQuestions(q3 + "\nОтвет: C", 2).skipped, [{ block: 3, text: "3. e\nA) 1\nB) 2\nC) 3\nОтвет: C", problem: "over_limit" }]);
});
