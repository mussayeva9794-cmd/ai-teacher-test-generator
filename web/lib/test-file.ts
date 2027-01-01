import { DICTATION_MODES } from "./dictation";
import { safeFileText } from "./file-name";
import { MAX_PASTE_LENGTH } from "./paste-questions";
import { MAX_QUESTIONS } from "./question-order";
import { hasVariantNames, isValidVariant } from "./question-validation";
import type { TestRow } from "./types";

// One test as a file that a teacher hands to a colleague. Only the fields listed here are written and read,
// so nothing about the author, students, links or results gets in, and nothing else from a file gets out.

const FORMAT = "mugalim-test";
const VERSION = 1;
export const MAX_TEST_FILE_BYTES = 2_000_000;

export type FileTest = Pick<TestRow, "title" | "topic" | "language" | "grade_level" | "variants">;

/** Why a file cannot be opened; people read the translation of it (serverErrors). */
export const TEST_FILE_ERRORS = {
  foreign: "This is not a Mugalim AI test file.",
  damaged: "The test file is damaged.",
  version: "The test file has an unknown version.",
  size: "The test file is too large.",
} as const;
export type TestFileProblem = keyof typeof TEST_FILE_ERRORS;

type Read = (value: unknown) => unknown;
const wrong = (): never => { throw new TypeError("Wrong field"); };
// The database stores neither a zero character nor a half of a surrogate pair.
const text = (max = MAX_PASTE_LENGTH): Read => value => typeof value === "string" && value.length <= max && !/[\0\p{Cs}]/u.test(value) ? value : wrong();
const number: Read = value => typeof value === "number" ? value : wrong();
const oneOf = (allowed: readonly string[]): Read => value => allowed.includes(value as string) ? value : wrong();
const list = (item: Read, max = MAX_QUESTIONS): Read => value => Array.isArray(value) && value.length <= max ? value.map(item) : wrong();
/** A new object with the listed fields only; a missing one is left out or takes its default. */
const record = (fields: Record<string, Read>, defaults: object = {}): Read => value => value && typeof value === "object" && !Array.isArray(value)
  ? { ...defaults, ...Object.fromEntries(Object.entries(fields).flatMap(([name, read]) => {
      const field = Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : null;
      return field === null || field === undefined ? [] : [[name, read(field)]];
    })) } : wrong();

/** The title as the database takes it; a character cut in half at the end is left out. */
const shortTitle = (title: string) => title.trim().slice(0, 180).replace(/\p{Cs}$/u, "");

const limits = record({ spelling: number, punctuation: number, total: number });
const question = record({
  // Answers are kept in objects under the question's id, so it must not be a built-in name such as "constructor".
  id: value => String(text(200)(value)) in {} ? wrong() : value,
  type: text(), question: text(), options: list(text()), pairs: list(record({ left: text(), right: text() })), items: list(text()),
  correct_answer: text(), correct_answers: list(text()), explanation: text(), skill_tag: text(), source_reference: text(), bloom_level: text(),
  dictation_mode: oneOf(DICTATION_MODES), grade_norms: record({ five: limits, four: limits, three: limits }),
  criteria: list(record({ name: text(), points: number })), min_words: number,
  variables: list(record({ name: text(), min: number, max: number, step: number })), formula: text(), unit: text(), tolerance: number,
  answer_kind: oneOf(["number", "expression"]),
}, { explanation: "", skill_tag: "" });
const variant = record({
  title: text(), instructions: text(), questions: list(question), sources: list(record({ label: text(), pages: text(), url: text() })), source_text: text(),
  assessment: record({ kind: text(), rows: list(record({ task: number, criterion: text(), descriptor: text(), points: number }), 60) }),
}, { instructions: "" });
const fileTest = record({
  title: value => shortTitle(String(text()(value))) || wrong(), topic: text(180), grade_level: text(80),
  language: oneOf(["russian", "kazakh", "english"]),
  variants: record(Object.fromEntries(["A", "B", "C", "D"].map(letter => [`Variant ${letter}`, variant]))),
}, { topic: "", grade_level: "" });

/** The test in the text of a file, or why it cannot be opened. The server runs the same check again. */
export function readTestFile(source: string): { test: FileTest } | { problem: TestFileProblem } {
  if (new TextEncoder().encode(source).length > MAX_TEST_FILE_BYTES) return { problem: "size" };
  let file;
  try { file = JSON.parse(source); } catch { return { problem: !source.trim() || source.includes(FORMAT) ? "damaged" : "foreign" }; }
  if (file?.format !== FORMAT) return { problem: "foreign" };
  if (file.version !== VERSION) return { problem: "version" };
  try {
    const test = fileTest(file.test) as FileTest;
    return test.title && test.language && hasVariantNames(Object.keys(test.variants ?? {})) && Object.values(test.variants).every(isValidVariant) ? { test } : { problem: "damaged" };
  } catch { return { problem: "damaged" }; }
}

/** The source material and the teacher's own notes to an essay go into the file too, which its author should know. */
export const hasPrivateMaterial = ({ variants }: FileTest) => Object.values(variants).some(({ source_text, sources, questions }) =>
  Boolean(source_text?.trim() || sources?.length) || questions.some(({ type, correct_answer }) => type === "essay" && Boolean(correct_answer?.trim())));

/** An old test may have no title: its topic or the title of a variant stands in for it. */
const fileTitle = ({ title, topic, variants }: FileTest) => shortTitle([title, topic, ...Object.values(variants).map(item => item.title)].find(text => text?.trim()) ?? "");

/** The text of the file, or null when the test could not be opened from it. */
export function writeTestFile(test: FileTest): string | null {
  const file = (content: FileTest) => JSON.stringify({ format: FORMAT, version: VERSION, test: content });
  const checked = readTestFile(file({ ...test, title: fileTitle(test) }));
  return "test" in checked ? file(checked.test) : null;
}

export const testFileName = (test: FileTest, note: string) => `${[...safeFileText(fileTitle(test))].slice(0, 100).join("").replace(/[. ]+$/, "") || "test"} (${note}).json`;
