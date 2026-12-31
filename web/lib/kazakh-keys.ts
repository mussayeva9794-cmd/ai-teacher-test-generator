// Kazakh letters for students whose keyboard has only the Russian layout.

const LETTERS = ["ә", "ғ", "қ", "ң", "ө", "ұ", "ү", "һ", "і"];
const KAZAKH_LETTER = /[әғқңөұүһі]/i;
/** The face of the key that makes the next letter a capital; the same in every language. */
export const CAPITAL_KEY = "Аа";
export const kazakhLetters = (capital: boolean) => capital ? LETTERS.map(letter => letter.toUpperCase()) : LETTERS;

type Texts = { instructions?: string; questions: readonly { question: string; copy_text?: string }[] };

/**
 * Whether typed answers get the letter keys. The language the teacher chose decides; a test marked otherwise counts
 * only when its texts are plainly Kazakh. About two in three Kazakh words have a letter of their own, so half of the
 * words is enough, while a Russian or English test that quotes a few Kazakh words stays below that.
 */
export function isKazakhTest(language: string | undefined, { instructions = "", questions }: Texts): boolean {
  if (language === "kazakh") return true;
  const text = [instructions, ...questions.flatMap(({ question, copy_text = "" }) => [question, copy_text])].join(" ");
  const words = text.replace(/\$[^$]*\$/g, " ").match(/\p{L}{2,}/gu) ?? [];
  return words.length >= 4 && words.filter(word => KAZAKH_LETTER.test(word)).length * 2 >= words.length;
}

type Field = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "maxLength">;

/** What the letter replaces: the selection, or the end of a field never used before. Null when there is no room left. */
export function letterRange({ value, selectionStart, selectionEnd, maxLength }: Field, used: boolean): [number, number] | null {
  const [start, end] = used ? [selectionStart, selectionEnd] : [value.length, value.length];
  // maxLength is -1 for a field without a limit.
  return maxLength >= 0 && value.length - (end - start) >= maxLength ? null : [start, end];
}
