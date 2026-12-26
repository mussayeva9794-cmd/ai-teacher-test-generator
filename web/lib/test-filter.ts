// Search and sorting for the teacher's test library. Pure: the loaded list is never changed.
import { languageLabel } from "./labels";
import type { TestRow } from "./types";

export type TestFilter = "all" | TestRow["status"];
export type TestSort = "newest" | "oldest" | "title";
type Searchable = Pick<TestRow, "title" | "topic" | "grade_level" | "language">;

const GRADE_WORD = "(?:класс(?:а|е|у|ы|ов)?|(?:сынып|сыныб)\\p{L}*|grades?)(?!\\p{L})";
const NUMBER_FIRST = new RegExp(`(\\d+)\\s*(?:й|th|(\\p{L}))?\\s*${GRADE_WORD}`, "gu");
const WORD_FIRST = new RegExp(`(?<![\\p{L}\\d])${GRADE_WORD}\\s+(\\d+)(?:\\s?(\\p{L})(?!\\p{L}))?`, "gu");
// "7 класс", "7-сынып" and "Grade 7" all become "7класс", so the number stays tied to the word.
const joinGrade = (_match: string, number: string, letter?: string) => `${number}класс${letter ? ` ${number}${letter}` : ""}`;

function normalize(value: string | null | undefined): string {
  return String(value || "").normalize("NFC").toLowerCase().replace(/ё/g, "е")
    .replace(/[«»“”„"'’.,:;!?()[\]/№–—-]/g, " ").replace(/\s+/g, " ").trim()
    .replace(NUMBER_FIRST, joinGrade).replace(WORD_FIRST, joinGrade);
}

function searchText(test: Searchable): string {
  const grade = normalize(test.grade_level);
  // Teachers often type just "7" as the grade; it is still found by "7 класс".
  const gradeText = grade && !/класс|сынып|сыныб|grade/.test(grade) ? normalize(`${grade} класс`) : grade;
  return [normalize(test.title), normalize(test.topic), gradeText, normalize(languageLabel(test.language))].join("\n");
}

/** Words of the query; empty when there is nothing to search for. */
export function searchWords(query: string): string[] {
  return normalize(query).split(" ").filter(Boolean);
}

/** Whole numbers only: "7" finds "7 класс" but not "17 класс". */
function includesWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    const end = at + word.length;
    if (!(/^\d/.test(word) && /\d/.test(text[at - 1] || "")) && !(/\d$/.test(word) && /\d/.test(text[end] || ""))) return true;
  }
  return false;
}

/** Every word has to be found, in any order. */
export function searchTests<T extends Searchable>(tests: readonly T[], query: string): T[] {
  const words = searchWords(query);
  return tests.filter(test => { const text = searchText(test); return words.every(word => includesWord(text, word)); });
}

/** Expects the order of /api/tests: newest first. */
export function sortTests<T extends { title: string }>(tests: readonly T[], sort: TestSort, locale: string): T[] {
  if (sort === "newest") return [...tests];
  if (sort === "oldest") return [...tests].reverse();
  // Some browsers ship without Kazakh collation; Russian is the closest order.
  const collator = new Intl.Collator([locale, "ru"], { numeric: true, sensitivity: "base" });
  return [...tests].sort((a, b) => collator.compare(a.title.trim(), b.title.trim()));
}
