import { mathParts } from "./math-parts";
import { normalized } from "./scoring";
import type { Question, TestVariant } from "./types";

// Letters of the other alphabet inside a word: a Latin "i" in "кiтап", a Cyrillic "с" in "сat". They look the same, but
// a typed answer is compared letter by letter. Silence is better than a false alarm: notation, units and formulas stay as they are.

const pairsOf = (from: string, to: string) => Object.fromEntries([...from].map((letter, i) => [letter, to[i]]));
const TO_CYRILLIC = pairsOf("aceiopxyhABCEHIKMOPTX", "асеіорхуһАВСЕНІКМОРТХ");
const TO_LATIN: Record<string, string> = { ...Object.fromEntries(Object.entries(TO_CYRILLIC).map(([latin, cyrillic]) => [cyrillic, latin])), У: "Y" };
// A capital Y looks like "Ү" and much like "У": it is "У" only next to letters that no Kazakh word with "Ү" has.
const RUSSIAN = /[вёфцчщъьэ]/i;

const LATIN = /\p{Script=Latin}/u, CYRILLIC = /\p{Script=Cyrillic}/u;
const WORD = /(?<![\p{L}\p{M}\p{N}])[\p{L}\p{M}]{3,}(?![\p{L}\p{M}\p{N}])/gu;
// Code in backquotes, or whatever stands between spaces.
const CHUNK = /`[^`]*`|[^\s`]+/g;
// An address, a name of a file or a site, code, LaTeX without dollar signs, a {place} for a number.
const NOT_PROSE = /^`|:\/\/|www\.|@|\p{L}\.[a-z]{2,}|[\\_^{}<>=#]/u;
// "кВт", "МПа", "СuSO" and "XXв" mix capitals; a word does not.
const ONE_CASE = /^(?:\p{Lu}?[\p{Ll}\p{M}]+|[\p{Lu}\p{M}]+)$/u;
const ALL_CAPITALS = /^[\p{Lu}\p{M}]+$/u;
const VOWEL = /[aeiouyаеёиоуыэюяәөұүі]/i;
// "Eкин", "Pатм", "cводы", "XXв": a sign with its index. No sign is called "o", and "i" before these letters begins a Kazakh word (іс, ішкі, ірі).
const SIGN = /^(?![oO]|i(?:[бзлңрш]|с(?!р)))(?:[a-zA-Z]|[A-Z]+)\p{Script=Cyrillic}+$/u;
// "Еmax" with a Cyrillic letter of energy.
const LATIN_SIGN = /^.(?:max|min|kin|pot)$/;
// "в Telegramе", "Vср": a Latin word or sign with a Cyrillic ending.
const WITH_ENDING = /^([a-zA-Z]+)\p{Script=Cyrillic}+$/u;

/** The word in one alphabet, or the word itself when it is not certain which letters are wrong. */
function fixWord(word: string, amongCyrillic: boolean): string {
  const letters = [...word.replace(/\p{M}/gu, "")];
  const latin = letters.filter(letter => LATIN.test(letter)), cyrillic = letters.filter(letter => CYRILLIC.test(letter));
  if (!latin.length || !cyrillic.length || latin.length + cyrillic.length < letters.length || !ONE_CASE.test(word)) return word;
  const swap = (table: Record<string, string>) => word.replace(/./gu, letter => table[letter] ?? letter);
  if (cyrillic.some(letter => !TO_LATIN[letter])) {
    const table = RUSSIAN.test(word) ? { ...TO_CYRILLIC, Y: "У" } : TO_CYRILLIC;
    return latin.every(letter => table[letter]) && !SIGN.test(word) && (ALL_CAPITALS.test(word) || VOWEL.test(swap(table))) ? swap(table) : word;
  }
  if (latin.every(letter => TO_CYRILLIC[letter]) || ALL_CAPITALS.test(word)) return word;
  const fixed = swap(TO_LATIN), head = WITH_ENDING.exec(word)?.[1];
  return VOWEL.test(fixed) && !LATIN_SIGN.test(fixed) && !(head && (amongCyrillic || head.length === 1)) ? fixed : word;
}

/** The text with every word in one alphabet; `found` hears each word that had to change. */
export function fixText(text: string, found?: (word: string) => void): string {
  const amongCyrillic = (text.match(WORD) ?? []).some(word => !LATIN.test(word) && CYRILLIC.test(word));
  return mathParts(text).map((part, i) => i % 2 ? `$${part}$` : part.replace(CHUNK, chunk => NOT_PROSE.test(chunk) ? chunk : chunk.replace(WORD, word => {
    const fixed = fixWord(word, amongCyrillic);
    if (fixed !== word) found?.(word);
    return fixed;
  }))).join("");
}

/** `typed`: some of the words are in an answer that the student types and the program compares letter by letter. */
type Fixed = { question: Question; words: string[]; typed: boolean };

/** A copy of the question with its words in one alphabet. Old tests may hold anything in their fields. */
export function fixQuestion(source: Question): Fixed {
  const question = structuredClone(source), words = new Set<string>();
  const { type, options } = question;
  const fix = <T,>(value: T) => (typeof value === "string" ? fixText(value, word => words.add(word)) : value) as T;
  const fixFields = <T extends object>(list: T[] | undefined, ...fields: (keyof T)[]) => {
    if (Array.isArray(list)) for (const item of list) if (item && typeof item === "object") for (const field of fields) item[field] = fix(item[field]);
  };
  let typed = false;
  fixFields([question], "question", "explanation", "skill_tag");
  if (type === "matching") fixFields(question.pairs, "left", "right");
  if (type === "ordering" && Array.isArray(question.items)) question.items = question.items.map(fix);
  if (type === "essay") fixFields(question.criteria, "name");
  if (Array.isArray(options)) {
    question.options = options.map(fix);
    // The key is the text of an option, perhaps in another case, so it becomes whatever its option has become.
    const fixKey = (key: string) => {
      const at = options.findIndex(option => normalized(option) === normalized(key));
      return at < 0 ? fix(key) : question.options![at] === options[at] ? key : question.options![at];
    };
    question.correct_answer = fixKey(question.correct_answer);
    if (Array.isArray(question.correct_answers)) question.correct_answers = question.correct_answers.map(fixKey);
  } else if (type !== "problem") {
    question.correct_answer = fix(question.correct_answer);
    typed = (type === "short_answer" || type === "dictation") && question.correct_answer !== source.correct_answer;
  }
  return { question, words: [...words], typed };
}

/** Every variant with its words in one alphabet, and how many words were corrected. */
export function fixLetters(variants: Record<string, TestVariant>): { variants: Record<string, TestVariant>; count: number } {
  let count = 0;
  const fixed = Object.entries(variants).map(([name, variant]) => [name, { ...variant, questions: variant.questions.map(item => {
    const { question, words } = fixQuestion(item);
    count += words.length;
    return question;
  }) }]);
  return { variants: Object.fromEntries(fixed), count };
}
