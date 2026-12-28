import test from "node:test";
import assert from "node:assert/strict";
import { parsePastedQuestions } from "../lib/paste-questions.ts";

// One question with these option lines: its correct answers, or the reason it was not taken.
const answers = (...lines) => {
  const { questions: [question], skipped } = parsePastedQuestions(["1. Вопрос?", ...lines].join("\n"), 50);
  return question && !skipped.length ? question.correct_answers ?? [question.correct_answer] : skipped.map(block => block.problem).join();
};

test("marks and answer lines name the correct option; mathematics is not mangled", () => {
  for (const [lines, expected] of [
    [["*A) 2*3", "B) -3"], ["2*3"]], [["A) да", "+ B) нет"], ["нет"]], [["A) *да", "B) нет"], ["да"]], [["а.да", "ә.нет*"], ["нет"]],
    [["A) +Астана", "B) Алматы"], ["Астана"]], [["A) +5", "*B) -5"], ["-5"]], [["+A) +5", "B) -5"], ["+5"]], [["A) *", "B) +", "Ответ: A"], ["*"]],
    [["A) +5", "B) 7"], "plus_unclear"], [["A) +ab", "B) -ab"], "plus_unclear"], [["A) +sin x", "B) x"], "plus_unclear"],
    // "В" is the third letter of А Б В Г but looks like the second one of A B C D.
    [["А) 1", "Б) 2", "В) 3", "Г) 4", "Ответ: В"], ["3"]], [["A) 1", "B) 2", "C) 3", "Жауабы: В"], ["2"]], [["А) 1", "В) 2", "С) 3", "Д) 4", "Answer: b, D."], ["2", "4"]],
    [["А) 1", "Б) 2", "В) 3", "Ответ: B"], "answer_unclear"], [["Ә) 1", "Б) 2", "Жауап: Ә"], "layout"], [["А) 1", "Ә) 2", "Б) 3", "Дұрыс жауап: ә"], ["2"]],
    [["A) 1", "B) 2", "Ответ: B) 2"], ["2"]], [["A) 1", "B) 2", "Ответ: C"], "answer_unclear"], [["*A) 1", "B) 2", "Ответ: B"], "answer_unclear"],
    [["A) 1", "B) 2"], "no_answer"], [["*A) 1"], "few_options"], [["*A) 1", "C) 2"], "layout"], [["А) 1 Б) 2", "*В) 3 Г) 4"], "layout"],
    [["*A) длинный", "хвост", "B) 2"], "layout"], [["*A) 1", "B) длинный", "хвост"], "layout"], [["*A) 1", "B) 1"], "options_duplicate"], [["*A) 1", "B)"], "options_empty"],
    [[..."ABCDEFG"].map(letter => `*${letter}) ${letter}`), "over_limit"], [[..."АБВГДЕ"].map((letter, i) => `${i ? "" : "*"}${letter}) ${i}`), ["0"]],
  ]) assert.deepEqual(answers(...lines), expected, lines.join(" | "));
});

test("text from Word is split into questions and nothing is lost", () => {
  const { questions, skipped } = parsePastedQuestions("Тест по истории\r\n\r\n1.\u00a0Верный\tпорядок?\r\n1) раз\r\n2) два\r\n*A)\u00a01, 2\r\nB) 2, 1\r\n2. Без вариантов\r\n3. Столица?\r\n\r\n*A) Астана\r\n\r\nB) Алматы\r\n\r\nЕщё вопрос?\r\nA) 1\r\nB) 2\r\nОтвет: A\r\nИ ещё?\r\nA) 1\r\nB) 2*", 50);
  assert.deepEqual(questions.map(question => question.question), ["Верный порядок?\n1) раз\n2) два", "Столица?", "Ещё вопрос?", "И ещё?"]);
  assert.deepEqual(skipped, [{ block: 1, text: "Тест по истории", problem: "few_options" }, { block: 3, text: "2. Без вариантов", problem: "few_options" }]);
  const many = [1, 2, 3].map(n => `${n}. Вопрос\n*A) 1\nB) 2`);
  assert.deepEqual(parsePastedQuestions(many.join("\n"), 2).skipped, [{ block: 3, text: many[2], problem: "over_limit" }]);
});
