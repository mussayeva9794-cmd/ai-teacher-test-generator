import test from "node:test";
import assert from "node:assert/strict";
import { shareMessage, whatsappUrl } from "../lib/share-message.ts";

const url = "https://example.com/s/abc-123";
const deadline = new Date(2026, 11, 28, 18, 0).toISOString();
const message = (settings = {}, { language = "russian", title = "Дроби", class_id = null } = {}) =>
  shareMessage({ title, language }, { url, class_id, settings: { allowed_students: [], deadline_at: null, timer_minutes: 0, strict_mode: false, leave_limit: 2, ...settings } });
const full = { deadline_at: deadline, timer_minutes: 40, strict_mode: true, question_seconds: 90 };

test("a class link with everything set lists it all in the language of the test", () => {
  const expected = {
    russian: ["Тест: Дроби", url, /^Срок сдачи: 28 декабря.* 18:00$/, "Время на выполнение: 40 минут", "На каждый вопрос: 90 секунд", "Вернуться к прошлым вопросам нельзя.", /через Google .* в списке класса\.$/, /^Нельзя уходить со страницы теста, .* после 3-го ухода /],
    kazakh: ["Тест атауы: Дроби", url, "Соңғы мерзім: 28 желтоқсан, 18:00", "Орындау уақыты: 40 минут", "Әр сұраққа берілетін уақыт: 90 секунд", "Алдыңғы сұрақтарға оралуға болмайды.", /сынып тізіміндегі .* Google арқылы кіріңіз\.$/, /^Тест бетінен шығуға, .* беттен 3 рет шықсаңыз, /],
    english: ["Test: Дроби", url, /^Deadline: 28 December.* 18:00$/, "Time limit: 40 minutes", "Time for each question: 90 seconds", "You cannot go back to previous questions.", /with Google .* on the class list\.$/, /^Do not leave the test page, .* if you leave 3 times, /],
  };
  for (const [language, lines] of Object.entries(expected)) {
    const actual = message(full, { language, class_id: "c1" }).split("\n");
    assert.equal(actual.length, lines.length, language);
    lines.forEach((line, i) => typeof line === "string" ? assert.equal(actual[i], line) : assert.match(actual[i], line));
  }
});

test("an open link without limits has only the title, the link and how to sign in", () => {
  assert.equal(message(), `Тест: Дроби\n${url}\nЧтобы открыть тест, войдите в свой аккаунт или зарегистрируйтесь.`);
  assert.equal(message({}, { language: "kazakh" }), `Тест атауы: Дроби\n${url}\nТестті ашу үшін аккаунтыңызға кіріңіз немесе тіркеліңіз.`);
  assert.equal(message({}, { language: "english" }), `Test: Дроби\n${url}\nTo open the test, sign in to your account or sign up.`);
});

test("an email list does not require Google, a class does", () => {
  const list = { allowed_students: ["a@school.kz"] };
  assert.match(message(list), /Войдите с той почтой, которая есть у учителя в списке учеников\./);
  assert.match(message(list, { language: "kazakh" }), /оқушылар тізіміндегі/);
  assert.match(message(list, { language: "english" }), /on the student list/);
  for (const language of ["russian", "kazakh", "english"]) {
    assert.doesNotMatch(message(list, { language }), /Google|a@school\.kz/);
    assert.match(message({}, { language, class_id: "c1" }), /Google/);
  }
});

test("automatic submission is mentioned only when the teacher turned it on", () => {
  assert.match(message({ strict_mode: true, leave_limit: 0 }), /после первого же ухода/);
  assert.match(message({ strict_mode: true, leave_limit: 0 }, { language: "english" }), /if you leave even once, your work/);
  assert.match(message({ strict_mode: true, leave_limit: 0 }, { language: "kazakh" }), /беттен бір рет шықсаңыз да, жұмыс/);
  assert.match(message({ strict_mode: true, leave_limit: null }), /учитель видит каждый уход\.$/);
  assert.doesNotMatch(message({ strict_mode: true, leave_limit: null }), /автоматически/);
});

test("a question limit is mentioned only in strict mode, where it applies", () => {
  for (const [n, word] of [[61, "секунда"], [62, "секунды"], [90, "секунд"]]) {
    assert.ok(message({ strict_mode: true, question_seconds: n }).includes(`: ${n} ${word}\nВернуться`));
  }
  assert.match(message({ strict_mode: true, question_seconds: 0 }), /abc-123\nВернуться к прошлым/);
  assert.doesNotMatch(message({ question_seconds: 90, one_question_at_a_time: true }), /секунд|Вернуться/);
});

test("minutes agree with the number", () => {
  for (const [n, word] of [[1, "минута"], [2, "минуты"], [5, "минут"], [11, "минут"], [21, "минута"], [44, "минуты"], [112, "минут"]]) {
    assert.ok(message({ timer_minutes: n }).includes(`: ${n} ${word}\n`), `${n} ${word}`);
  }
  assert.match(message({ timer_minutes: 1 }, { language: "english" }), /1 minute\n/);
});

test("an empty title and special characters are safe", () => {
  assert.ok(message({}, { title: "  " }).startsWith(`Пройдите тест по ссылке:\n${url}\n`));
  const text = message({}, { title: " «Х & Y»?\n100% #1 + ә " });
  assert.ok(text.startsWith("Тест: «Х & Y»? 100% #1 + ә\n"));
  assert.equal(new URL(whatsappUrl(text)).searchParams.get("text"), text);
});
