// Search and sorting for the teacher's test library. Pure: the loaded list is never changed.
import { languageLabel } from "./labels";
import type { TestRow } from "./types";

export type TestFilter = "all" | "to_check" | TestRow["status"];
export type TestSort = "newest" | "oldest" | "title";
type Searchable = Pick<TestRow, "title" | "topic" | "grade_level" | "language">;

type QueryWord = { text: string; last: boolean; after: string; glued: boolean };

const GRADE_WORDS = ["класс", "сынып", "grade"];
const IS_GRADE_WORD = /^(?:кл|класс(?:ами?|ах|о[вм]?|[аеуы])?|сыны[пб]\p{L}*|grades?)$/u;
const ORDINAL_ENDINGS = ["й", "ый", "го", "му", "м", "х", "я", "ю", "ші", "шы", "th", "st", "nd", "rd"];

/** Runs of letters and runs of digits: "7А-сынып" is "7", "а", "сынып". */
function split(value: string | null | undefined) {
  const text = String(value || "").normalize("NFC").toLowerCase().replace(/ё/g, "е");
  return [...text.matchAll(/[\p{L}\p{M}]+|\d+/gu)].map((match, index, all) => {
    const before = all[index - 1];
    const gap = before ? text.slice(before.index + before[0].length, match.index) : "";
    // The number this word follows, if any.
    return { text: match[0], after: /^\p{L}/u.test(match[0]) && before && /^\d/.test(before[0]) ? before[0] : "", gap };
  });
}

/** Words of the query; empty when there is nothing to search for. The last one may still be unfinished. */
export function searchWords(query: string): QueryWord[] {
  return split(query).map(({ text, after, gap }, index, all) => ({ text, after, glued: Boolean(after) && /^(?:-| ?[«"“„])?$/.test(gap), last: index === all.length - 1, gap }))
    // "7-й", "7-го" and "7-ші" mean 7.
    .filter(({ text, after, gap, last }) => !(after && /^-?$/.test(gap) && ORDINAL_ENDINGS.some(ending => last ? ending.startsWith(text) : ending === text)));
}

function matcher(test: Searchable): (word: QueryWord) => boolean {
  const parts = [test.title, test.topic, test.grade_level, languageLabel(test.language)].flatMap(split);
  const graded = Boolean(test.grade_level?.trim()) || parts.some(part => IS_GRADE_WORD.test(part.text));
  const words = [...parts.map(part => part.text), ...(graded ? GRADE_WORDS : [])];
  return ({ text, last, after, glued }) => {
    // A finished number is matched whole: "1 класс" does not find grade 10.
    if (/^\d/.test(text)) return words.some(word => last ? word.startsWith(text) : word === text);
    // "7а", "7-а" and "7 «а»" are a class letter, not the start of "алгебра", unless the test itself says "7 алгебра".
    if (glued && text.length === 1) return words.includes(text) || (last
      && (parts.some(part => part.after === after && part.text.startsWith(text)) || (graded && GRADE_WORDS.some(word => word.startsWith(text)))));
    if (graded && IS_GRADE_WORD.test(text)) return true;
    // An unfinished short word matches anywhere, so a test never disappears and comes back while typing.
    return words.some(word => last || text.length >= 3 ? word.includes(text) : word.startsWith(text));
  };
}

/** "to_check" looks across every status: a closed test may still have works to mark. */
export function filterTests<T extends Pick<TestRow, "status" | "to_check">>(tests: readonly T[], filter: TestFilter): T[] {
  return tests.filter(test => filter === "all" || (filter === "to_check" ? Boolean(test.to_check) : test.status === filter));
}

/** Every word has to be found, in any order. */
export function searchTests<T extends Searchable>(tests: readonly T[], query: string): T[] {
  const words = searchWords(query);
  return tests.filter(test => words.every(matcher(test)));
}

/** Expects the order of /api/tests: newest first. */
export function sortTests<T extends { title: string }>(tests: readonly T[], sort: TestSort, locale: string): T[] {
  if (sort === "newest") return [...tests];
  if (sort === "oldest") return [...tests].reverse();
  // Some browsers ship without Kazakh collation; Russian is the closest order.
  const collator = new Intl.Collator([locale, "ru"], { numeric: true, sensitivity: "base" });
  return [...tests].sort((a, b) => collator.compare(a.title.trim(), b.title.trim()));
}
