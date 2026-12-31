import test from "node:test";
import assert from "node:assert/strict";
import { addPoints, newTeams, ranking } from "../lib/team-game.ts";
import { dictionaries } from "../lib/i18n/dictionaries/index.ts";

const teams = (...scores) => scores.map((score, i) => ({ name: "ABCD"[i], score }));
const places = (...scores) => ranking(teams(...scores)).map(({ name, place }) => `${place}${name}`).join(" ");

test("teams start at zero, an empty name takes the default of its own place", () => {
  assert.deepEqual(newTeams(["", " Барыс ", "  "], n => `Team ${n}`), [{ name: "Team 1", score: 0 }, { name: "Барыс", score: 0 }, { name: "Team 3", score: 0 }]);
});

test("points go to one team, never below zero, and the old scores are left as they were", () => {
  const before = teams(0, 2);
  assert.deepEqual(addPoints(before, 1, 1), teams(0, 3));
  assert.deepEqual(addPoints(before, 1, -1), teams(0, 1));
  assert.deepEqual(addPoints(before, 0, -1), teams(0, 2));
  assert.deepEqual(addPoints(addPoints(before, 0, -1), 0, 1), teams(1, 2));
  assert.deepEqual(before, teams(0, 2));
});

test("the ranking shares places between equal scores and skips the next one", () => {
  assert.equal(places(1, 3, 2), "1B 2C 3A");
  assert.equal(places(2, 5, 5, 1), "1B 1C 3A 4D");
  assert.equal(places(4, 1, 1), "1A 2B 2C");
  assert.equal(places(0, 0), "1A 1B");
  assert.equal(places(10, 9), "1A 2B");
  const given = teams(1, 2);
  ranking(given);
  assert.deepEqual(given, teams(1, 2), "the scoreboard keeps its order");
});

test("every language names each team, place and button differently, without symbols", () => {
  for (const [locale, { testPage: p }] of Object.entries(dictionaries)) {
    const texts = [p.teamsPlay, p.teamsCount, p.teamsHint, p.teamsStart, p.teamsCancel, p.teamsFinish, p.teamsLeave, p.teamsAgain, p.teamPlus("X"), p.teamMinus("X"), p.teamsWinner("X"), p.teamsTie("X, Y"),
      ...[1, 2, 3, 4].flatMap(n => [p.teamName(n), p.teamPlace(n)])];
    assert.equal(new Set(texts).size, texts.length, locale);
    assert.ok(p.teamPlus("X").startsWith("+1") && p.teamMinus("X").startsWith("−1"), "the name contains the text on the button");
    for (const text of texts) assert.match(text, /^[\p{L}\p{N} .,:?+−-]+$/u, locale);
  }
});
