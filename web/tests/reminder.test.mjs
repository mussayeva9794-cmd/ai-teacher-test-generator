import test from "node:test";
import assert from "node:assert/strict";
import { reminderLink, reminderNames, reminderText } from "../lib/reminder.ts";
import { WHATSAPP_URL_LIMIT, whatsappUrl } from "../lib/share-message.ts";

const now = Date.UTC(2026, 11, 27, 15);
const url = "https://example.com/s/abc-123";
const past = { deadline_at: "2026-12-26T13:00:00.000Z" }, future = { deadline_at: "2026-12-28T13:00:00.000Z" };
const link = (id, more = {}) => ({ id, url: `https://example.com/s/${id}`, class_id: "7A", variant_name: "Variant A", is_active: true, settings: { deadline_at: null, allowed_students: [] }, created_at: "2026-12-20T10:00:00Z", outdated: null, ...more });
const chosen = (...links) => { const found = reminderLink(links, "7A", now); return typeof found === "string" ? found : [found.link.id, found.open]; };
const member = (name, id = name) => ({ id, email: `${id}@school.kz`, student_id: null, name });
const text = (names, { title = "Дроби", language = "russian", settings = {} } = {}) => reminderText({ title, language }, { url, class_id: "7A", settings }, names);

test("the message has the title, the deadline, the link and the names in the language of the test", () => {
  const settings = { deadline_at: new Date(2026, 11, 28, 18, 0).toISOString() }, names = ["Аружан", "Болат"];
  assert.match(text(names, { settings }), /^Напоминание о тесте: Дроби\nСрок сдачи: 28 декабря.* 18:00\nhttps:\/\/example\.com\/s\/abc-123\n\nКого ещё ждём:\nАружан\nБолат\n\nВойдите через Google с той почтой, которая есть у учителя в списке класса\.\nЕсли что-то не получается, напишите учителю\.$/);
  assert.equal(text(names, { settings, language: "kazakh" }), `Тест туралы еске саламыз: Дроби\nСоңғы мерзім: 28 желтоқсан, 18:00\n${url}\n\nМына оқушылардың жұмысын күтіп отырмыз:\nАружан\nБолат\n\nМұғалімнің сынып тізіміндегі поштаңызбен Google арқылы кіріңіз.\nБірдеңе шықпай жатса, мұғалімге жазыңыз.`);
  assert.match(text(["Болат"], { language: "kazakh" }), /\n\nМына оқушының жұмысын күтіп отырмыз:\nБолат\n/);
  assert.match(text(names, { settings, language: "english" }), /^A reminder about the test: Дроби\nDeadline: 28 December.* 18:00\nhttps:\S+\n\nWe are still waiting for work from:\nАружан\nБолат\n\nSign in with Google .*\nIf something isn't working, write to your teacher\.$/);
});

test("the heading counts the students, not the names written", () => {
  const heading = (language, names, missing) => reminderText({ title: "Дроби", language }, { url, class_id: "7A", settings: {} }, names, missing).split("\n")[3];
  // Two namesakes, or one student with a name and one without.
  assert.equal(heading("kazakh", ["Вера"], 2), "Мына оқушылардың жұмысын күтіп отырмыз:");
  assert.equal(heading("kazakh", ["Вера"], 1), "Мына оқушының жұмысын күтіп отырмыз:");
  // These read the same for one and for many.
  for (const missing of [1, 2]) {
    assert.equal(heading("russian", ["Вера"], missing), "Кого ещё ждём:");
    assert.equal(heading("english", ["Вера"], missing), "We are still waiting for work from:");
  }
});

test("without a deadline, a title or names the message has no empty parts", () => {
  assert.equal(text([], { title: " \n ", settings: null }), `Напоминание: пройдите, пожалуйста, тест по ссылке.\n${url}\n\nВойдите через Google с той почтой, которая есть у учителя в списке класса.\nЕсли что-то не получается, напишите учителю.`);
  assert.ok(text(["А"], { title: " 1/2 \n + 1/3 " }).startsWith(`Напоминание о тесте: 1/2 + 1/3\n${url}\n\nКого ещё ждём:\nА\n`));
});

test("only an open link of this class before its deadline is used", () => {
  assert.deepEqual(chosen(link("a", { settings: future })), ["a", 1]);
  assert.deepEqual(chosen(link("a", { settings: null })), ["a", 1]);
  assert.equal(chosen(link("a", { is_active: false })), "closed");
  assert.equal(chosen(link("a", { settings: past })), "expired");
  // Opening it again would not help: its deadline has passed as well.
  assert.equal(chosen(link("a", { is_active: false, settings: past })), "expired");
  assert.equal(chosen(link("a", { settings: past }), link("b", { is_active: false, settings: future })), "closed");
  // Links of another class, for anyone and for a list of emails are not this class's.
  const others = [link("x", { class_id: "7B" }), link("y", { class_id: null }), link("z", { class_id: null, settings: { allowed_students: ["a@school.kz"] } })];
  assert.equal(chosen(...others, link("a", { is_active: false })), "closed");
  assert.deepEqual(chosen(...others, link("a")), ["a", 1]);
});

test("of several open links the current version comes first, then the newest, whatever the order", () => {
  const day = (n) => ({ created_at: `2026-12-${n}T10:00:00Z` });
  const links = [link("old", day(20)), link("new", day(22)), link("newest-closed", { ...day(24), is_active: false }), link("newest-past", { ...day(25), settings: past }), link("outdated", { ...day(23), outdated: 0 })];
  assert.deepEqual(chosen(...links), ["new", 3]);
  assert.deepEqual(chosen(...links.toReversed()), ["new", 3]);
  assert.deepEqual(chosen(link("b"), link("a")), ["a", 2]);
  assert.deepEqual(chosen(link("outdated", { outdated: 2 })), ["outdated", 1]);
});

test("names stay on one line without WhatsApp formatting; emails are never used", () => {
  const names = (...list) => reminderNames(list.map((name, i) => member(name, `m${i}`)), []).names;
  assert.deepEqual(names("Иванов\r\nПётр", "*Анна*  ~Ким~", "```Олег_Цой```", "> - Болат", "Айгүл\u200b\u202e", "Анна-Мария О'Нил"), ["Айгүл", "Анна Ким", "Анна-Мария О'Нил", "Болат", "Иванов Пётр", "Олег Цой"]);
  const found = reminderNames([member(null, "a"), member("b@school.kz", "b"), member(" * ", "c"), member("Вера")], []);
  assert.deepEqual(found, { names: ["Вера"], unnamed: 3, shared: [] });
  assert.doesNotMatch(text(found.names), /@/);
  assert.doesNotThrow(() => whatsappUrl(text(names("Имя \ud83d"))));
});

test("namesakes are written once and pointed out to the teacher, also when one of them has submitted", () => {
  const [one, two, other] = [member("Али Омаров", "a"), member("али  омаров", "b"), member("Вера")];
  assert.deepEqual(reminderNames([one, two, other], [one, two, other]), { names: ["Али Омаров", "Вера"], unnamed: 0, shared: ["Али Омаров"] });
  assert.deepEqual(reminderNames([two], [one, two, other]).shared, ["али омаров"]);
  assert.deepEqual(reminderNames([other], [one, two, other]).shared, []);
});

test("a whole class of thirty fits the WhatsApp button, a list of a hundred does not", () => {
  const names = (n) => Array.from({ length: n }, (_, i) => `Нурмухамедова Айгерим ${i}`);
  assert.ok(whatsappUrl(text(names(30), { settings: future })).length <= WHATSAPP_URL_LIMIT);
  assert.ok(whatsappUrl(text(names(100), { settings: future })).length > WHATSAPP_URL_LIMIT);
});
