import test from "node:test";
import assert from "node:assert/strict";
import { completeAttempts, notSubmitted } from "../lib/not-submitted.ts";

const member = (id, student_id = null, name = null) => ({ id, email: `${id}@school.kz`, student_id, name });
const group = (id, members, is_active = true) => ({ id, name: id, is_active, web_class_members: members });
const link = (id, class_id, is_active = true) => ({ id, class_id, is_active });
const attempt = (student_id, link_id = "l1", more = {}) => ({ id: `a-${student_id}`, link_id, student_id, student_name: "Student", student_email: `${student_id}@mail.kz`, ...more });
const missing = (...args) => notSubmitted(...args).classes.map((row) => [row.id, row.total, row.missing]);

test("every stored attempt counts as submitted; never signed in does not; namesakes are told apart by email", () => {
  const members = [member("a", "s1", "Аружан"), member("b", "s2", "Болат"), member("c")];
  // Waiting for review (null percentage) and auto-submitted work is submitted work.
  assert.deepEqual(missing([link("l1", "7A")], [group("7A", members)], [attempt("s1", "l1", { percentage: null }), attempt("s2", "l1", { integrity: { auto_submitted: true } })]), [["7A", 3, ["c@school.kz"]]]);
  const namesakes = [group("7A", [member("a", "s1", "Али Омаров"), member("b", "s2", "Али Омаров")])];
  assert.deepEqual(missing([link("l1", "7A")], namesakes, [attempt("s1")]), [["7A", 2, ["Али Омаров (b@school.kz)"]]]);
});

test("an attempt by any link counts, matched by account or by email; accounts on no roster are named", () => {
  const classes = [group("7A", [member("a", "s1"), member("b"), member("c")]), group("old", [member("x", "s8")], false)];
  const byOpenLink = [attempt("s1", "open"), attempt("s2", "open", { student_email: "B@School.kz" }),
    attempt("s3", "open", { student_name: "c@school.kz", student_email: null })]; // as the API sends a nameless student
  const links = [link("l1", "7A"), link("open", null)];
  assert.deepEqual(notSubmitted(links, classes, byOpenLink), { classes: [{ id: "7A", name: "7A", total: 3, missing: [] }], outside: [] });
  assert.deepEqual(notSubmitted(links, classes, [attempt("s9"), attempt("s8", "open"), attempt("s1")]).outside, ["s8", "s9"]);
});

test("several links show a class once; archived, unshared and mistaken classes are left out", () => {
  const classes = [group("7A", [member("a", "s1")]), group("7B", [member("b", "s2"), member("e", "s5")]), group("old", [member("c")], false), group("empty", []), group("unshared", [member("d")]), group("mistake", [member("f")])];
  const links = [link("l1", "7A"), link("l2", "7A", false), link("l3", "7B", false), link("l4", "old"), link("l5", "empty"), link("l6", "mistake", false), link("l7", "deleted")];
  // The closed 7B link was used, so the rest of 7B is still listed.
  assert.deepEqual(missing(links, classes, [attempt("s2", "l3")]), [["7A", 1, ["a@school.kz"]], ["7B", 2, ["e@school.kz"]], ["empty", 0, []]]);
  // One work counts in every class the student is in.
  assert.deepEqual(missing(links, [group("7A", [member("a", "s1")]), group("7B", [member("a", "s1"), member("b")])], [attempt("s1"), attempt("s9", "l3")]), [["7A", 1, []], ["7B", 2, ["b@school.kz"]]]);
});

test("attempts are complete only when they add up to the server's count", () => {
  const [a, b, c, d] = ["s1", "s2", "s3", "s4"].map((id) => attempt(id));
  assert.deepEqual(completeAttempts([a, b], [a], 1), [a]); // one page holds everything, b was reset
  assert.deepEqual(completeAttempts([a, b], [c, b], 3), [c, b, a]);
  assert.equal(completeAttempts([], [b], 3), null);
  assert.equal(completeAttempts([a, b, c], [d, c], 3), null); // one was reset, one is new
  assert.equal(completeAttempts([a, b], [c], 3), null); // no overlap: more may be missing
});
