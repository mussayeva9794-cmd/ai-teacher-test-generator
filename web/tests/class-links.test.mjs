import test from "node:test";
import assert from "node:assert/strict";
import { parseSettings } from "../lib/assessment.ts";
import { chosenClasses, linkClasses, linksForMessage, otherClasses, sameSettings, splitClasses } from "../lib/class-links.ts";
import { shareMessage } from "../lib/share-message.ts";

const row = (id, name, members = 1, is_active = true) => ({ id, name, is_active, created_at: "", web_class_members: Array.from({ length: members }, (_, i) => ({ id: `${id}${i}`, email: `${i}@example.com`, student_id: null, created_at: "" })) });
const classes = [row("a", "7А"), row("b", "7Б"), row("v", "7В"), row("g", "7Г", 0), row("old", "6А", 5, false)];
const abv = classes.slice(0, 3);
// As the form sends them: the full screen is on, though strict mode is not.
const settings = { allowed_students: [], deadline_at: "2099-12-28T13:00:00.000Z", timer_minutes: 40, one_question_at_a_time: true, randomize: true, reveal_score: false, reveal_answers: false, strict_mode: false, leave_limit: 2, question_seconds: 90, require_fullscreen: true };
const wanted = { variant_name: "Variant A", settings };
const link = (class_id, extra = {}) => ({ url: `https://example.com/s/${class_id}`, class_id, variant_name: "Variant A", is_active: true, outdated: null, settings: parseSettings(settings), ...extra });
const names = rows => rows.map(item => item.name);

/** A server that keeps links as the real one does; `fails` are the classes it refuses, `loses` those whose answer never arrives. */
function server(links = [], { fails = [], loses = [] } = {}) {
  const state = { links: [...links], fails, loses, asked: [], lists: 0, listFails: [] };
  state.list = async () => { if (state.listFails.includes(++state.lists)) throw new Error("list"); return [...state.links]; };
  state.create = async id => {
    state.asked.push(id);
    if (state.fails.includes(id)) throw new Error(`no ${id}`);
    const made = link(id, { url: `https://example.com/s/${id}-${state.asked.length}` });
    state.links.unshift(made);
    if (state.loses.includes(id)) throw new Error("connection lost");
    return made.url;
  };
  return state;
}
const press = (state, chosen = abv) => linkClasses(chosen, wanted, state.list, state.create);

test("other classes are offered only when there is a chosen class and another one with students", () => {
  assert.deepEqual(names(otherClasses(classes, "a")), ["7Б", "7В", "7Г"]);
  assert.deepEqual(otherClasses(classes, ""), []);
  assert.deepEqual(otherClasses(classes, "g"), [], "an empty class cannot take a test");
  assert.deepEqual(otherClasses(classes, "old"), []);
  assert.deepEqual(otherClasses([], ""), []);
  assert.deepEqual(otherClasses([classes[0]], "a"), [], "one class");
  assert.deepEqual(otherClasses([classes[0], classes[3], classes[4]], "a"), [], "the others are empty or archived");
});

test("chosen classes keep the order of the list and leave out empty, archived and repeated ones", () => {
  assert.deepEqual(names(chosenClasses(classes, "b", ["v", "a"])), ["7А", "7Б", "7В"]);
  assert.deepEqual(names(chosenClasses(classes, "a", ["g", "old", "v", "gone"])), ["7А", "7В"]);
  assert.deepEqual(chosenClasses(classes, "a", []), []);
  assert.deepEqual(chosenClasses(classes, "a", ["a", "g"]), [], "only one class is left: the ordinary form");
  assert.deepEqual(chosenClasses(classes, "", ["a", "b"]), []);
});

test("three classes get a link each, in order", async () => {
  const state = server();
  const { links, made, failure } = await press(state);
  assert.deepEqual(state.asked, ["a", "b", "v"]);
  assert.equal(failure, undefined);
  const { ready, missing, other } = splitClasses(abv, links, wanted, made);
  assert.deepEqual(ready, [["7А", "a-1"], ["7Б", "b-2"], ["7В", "v-3"]].map(([name, token]) => ({ name, url: `https://example.com/s/${token}`, settings: parseSettings(settings) })));
  assert.deepEqual([missing, other], [[], []]);
  await press(state);
  assert.equal(state.asked.length, 3, "one more press makes nothing new");
});

test("a class that fails does not stop the rest, and the next press creates only its link", async () => {
  const state = server([], { fails: ["b"] });
  const first = await press(state);
  const split = splitClasses(abv, first.links, wanted, first.made);
  assert.deepEqual([names(split.ready), split.missing], [["7А", "7В"], ["7Б"]]);
  assert.equal(first.failure.message, "no b");
  state.fails = [];
  const second = await press(state);
  assert.deepEqual(state.asked, ["a", "b", "v", "b"]);
  assert.equal(second.failure, undefined);
  assert.deepEqual(names(splitClasses(abv, second.links, wanted, second.made).ready), ["7А", "7Б", "7В"]);
});

test("the first reason is the one reported", async () => {
  assert.equal((await press(server([], { fails: ["b", "v"] }))).failure.message, "no b");
});

test("a link whose answer was lost is found in the list and not made again", async () => {
  const state = server([], { loses: ["b"] });
  const { links, made } = await press(state);
  assert.equal(made.b, undefined);
  assert.deepEqual(splitClasses(abv, links, wanted, made).missing, []);
  await press(state);
  assert.equal(state.asked.length, 3);
});

test("nothing is created while the existing links are unknown", async () => {
  const state = server();
  state.listFails = [1];
  await assert.rejects(press(state), /list/);
  assert.deepEqual(state.asked, []);
});

test("created links are shown even if the list cannot be loaded afterwards", async () => {
  const state = server([link("a")], { fails: ["v"] });
  state.listFails = [2];
  const { links, made } = await press(state);
  const { ready, missing } = splitClasses(abv, links, wanted, made);
  assert.deepEqual([names(ready), missing], [["7А", "7Б"], ["7В"]]);
});

test("only an open, up-to-date link with the same variant and settings counts", () => {
  const split = extra => splitClasses([classes[0]], [link("a", extra)], wanted);
  assert.deepEqual(names(split({}).ready), ["7А"]);
  assert.deepEqual(names(split({ outdated: undefined }).ready), ["7А"]);
  for (const [extra, other] of [
    [{ variant_name: "Variant B" }, ["7А"]],
    [{ settings: parseSettings({ ...settings, timer_minutes: 30 }) }, ["7А"]],
    [{ settings: parseSettings({ ...settings, deadline_at: null }) }, ["7А"]],
    [{ is_active: false }, []],
    [{ outdated: 0 }, []],
    [{ outdated: 2 }, []],
    [{ settings: parseSettings({ ...settings, deadline_at: "2026-01-01T00:00:00.000Z" }) }, []],
    [{ class_id: "b" }, []],
    [{ class_id: null }, []],
  ]) assert.deepEqual([split(extra).ready, split(extra).missing, split(extra).other], [[], ["7А"], other], JSON.stringify(extra));
});

test("values that the server corrects are still the same settings", () => {
  const typed = { ...settings, timer_minutes: 999, strict_mode: true, question_seconds: 3 };
  assert.equal(splitClasses([classes[0]], [link("a", { settings: parseSettings(typed) })], { variant_name: "Variant A", settings: typed }).ready.length, 1);
});

test("a link closed after it was made is missing again", () => {
  const closed = link("a", { is_active: false });
  assert.deepEqual(splitClasses([classes[0]], [closed], wanted, { a: closed.url }).missing, ["7А"]);
});

test("one message has a line for every class, in the language of the test", () => {
  const ready = [{ name: "7А", url: "https://example.com/s/1", settings }, { name: "7Б", url: "https://example.com/s/2", settings }];
  for (const [language, title, timer] of [["russian", "Тест", "Время на выполнение: 40 минут"], ["kazakh", "Тест атауы", "Орындау уақыты: 40 минут"], ["english", "Test", "Time limit: 40 minutes"]]) {
    const lines = shareMessage({ title: "Дроби", language }, linksForMessage(ready)).split("\n");
    assert.deepEqual([...lines.slice(0, 3), lines[4]], [`${title}: Дроби`, "7А: https://example.com/s/1", "7Б: https://example.com/s/2", timer]);
    assert.match(lines.at(-1), /Google/);
  }
});

// Everything the form can send for a class: typed numbers may be out of range or not whole.
const choices = {
  deadline_at: [null, "2099-12-28T13:00:00.000Z", "2099-12-29T13:00:00.000Z"],
  timer_minutes: [0, 1, 40, 40.5, 240, 241, 999, -5],
  one_question_at_a_time: [true, false],
  randomize: [true, false],
  reveal_score: [true, false],
  reveal_answers: [true, false],
  strict_mode: [true, false],
  leave_limit: [0, 1, 2, 3, null],
  question_seconds: [0, 0.5, 3, 15, 90, 90.5, 600, 700, -1],
  require_fullscreen: [true, false],
};
const combinations = Object.entries(choices).reduce((all, [key, values]) => all.flatMap(form => values.map(value => ({ ...form, [key]: value }))), [{ allowed_students: [] }]);
/** The request and the database both carry the settings as JSON. */
const store = form => JSON.parse(JSON.stringify(parseSettings(JSON.parse(JSON.stringify(form)))));

test("every combination of the form is the same as what the server stores for it, and differs once any field is stored differently", () => {
  assert.equal(combinations.length, 3 * 8 * 5 * 9 * 2 ** 6);
  const seen = new Set();
  for (const form of combinations) {
    const stored = store(form);
    if (!sameSettings(form, stored)) assert.fail(`not the same: ${JSON.stringify(form)}`);
    const text = JSON.stringify(stored);
    for (const [key, values] of Object.entries(choices)) for (const value of values) {
      // Some values are corrected to one: 241 and 999 minutes, or the full screen without strict mode.
      const changed = { ...form, [key]: value }, differs = JSON.stringify(parseSettings(changed)) !== text;
      if (sameSettings(changed, stored) === differs) assert.fail(`${key}=${value}, differs: ${differs}, ${JSON.stringify(form)}`);
      if (differs) seen.add(key);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(choices).sort(), "every field was seen to matter");
});

test("the combinations cover every setting there is", () => {
  assert.deepEqual(Object.keys(parseSettings({})).sort(), [...Object.keys(choices), "allowed_students"].sort());
});

test("any one stored field that is changed makes the settings different", () => {
  const form = { ...settings, strict_mode: true };
  const other = { allowed_students: ["a@example.com"], deadline_at: null, timer_minutes: 41, one_question_at_a_time: false, randomize: false, reveal_score: true, reveal_answers: true, strict_mode: false, leave_limit: null, question_seconds: 0, require_fullscreen: false };
  assert.deepEqual(Object.keys(other).sort(), Object.keys(parseSettings({})).sort());
  for (const [key, value] of Object.entries(other)) assert.equal(sameSettings(form, { ...store(form), [key]: value }), false, key);
});

test("fields missing from an older link mean what the server takes them for", () => {
  for (const old of [null, {}, { timer_minutes: 10 }, { strict_mode: true }, { strict_mode: true, leave_limit: null }, { randomize: false }]) {
    assert.ok(sameSettings(parseSettings(old), old), JSON.stringify(old));
    assert.equal(sameSettings({ ...parseSettings(old), reveal_score: true }, old), false);
  }
});

test("an unknown field or an odd value counts as different", () => {
  for (const extra of [{ max_attempts: 2 }, { timer_minutes: "40" }, { randomize: null }, { deadline_at: "2099-12-28T13:00:00Z" }]) {
    assert.equal(sameSettings(settings, { ...store(settings), ...extra }), false, JSON.stringify(extra));
  }
});

test("the message has the stored numbers whether the link is listed or only just made", () => {
  const typed = { ...settings, timer_minutes: 300, strict_mode: true, question_seconds: 5 }, form = { variant_name: "Variant A", settings: typed };
  const stored = link("a", { settings: parseSettings(typed) });
  const listed = splitClasses([classes[0]], [stored], form), made = splitClasses([classes[0]], [], form, { a: stored.url });
  assert.deepEqual(made.ready, listed.ready);
  assert.deepEqual(linksForMessage(made.ready).settings, parseSettings(typed));
  assert.match(shareMessage({ title: "", language: "russian" }, linksForMessage(listed.ready)), /: 240 минут\n.*: 15 секунд\n/);
});
