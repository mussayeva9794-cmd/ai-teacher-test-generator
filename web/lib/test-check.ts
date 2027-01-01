import { fixQuestion } from "./lookalike-letters";
import { mathParts, mathPlain } from "./math-parts";
import { isWrittenType, questionProblem } from "./question-validation";
import type { Question } from "./types";

// Advice on a whole variant before it is handed out; what is wrong inside one question is questionProblem's business.
// Silence is better than a false alarm: two questions are the same only when their right answers say so too.

// conflict: the same question with different right answers. place: where the right option stands, from 0.
// letters: words with letters of the other alphabet; those in a typed answer cost the student points.
export type Finding = { kind: "letters" | "same" | "conflict" | "longest" | "position" | "explanation" | "topic"; numbers: number[]; total: number; place?: number; letters?: Letters };
export type Letters = { words: { number: number; word: string }[]; short: number[]; dictation: number[] };
// skipped: the numbers of written works and unfinished questions, where only the letters are looked at.
export type TestCheck = { findings: Finding[]; skipped: number[] };

// The right option is clearly the longest when it is both this many times and this many characters longer than any other.
const LONGER_TIMES = 1.3, LONGER_BY = 10;
const MIN_LONGEST = 4, LONGEST_SHARE = 0.5;
// Five of five, six of eight, nine of fifteen: with four options chance alone does this in about 2 tests of 100 or fewer.
const MIN_PLACE = 5;
const placeShare = (total: number) => total < 15 ? 0.75 : 0.6;

// Words that ask, without telling what about. A negation is not one of them.
const FILLER = new RegExp(`^(?:${[
  "во|на|из|со|об|ко|по|для|это|ли|же|как|как(?:ой|ая|ое|ие|ого|ом|ую|им|ими|их)|кто|что|чем|чему|чего|кем|где|когда|сколько|явля[а-я]+|называ[а-я]+|равн[а-я]+|равен|будет|город[а-я]{0,2}",
  "назовите|укажите|выберите|определите|найдите|вычислите|отметьте|правильн[а-я]+|верн[а-я]+|ответ[а-я]?|вариант[а-я]?|следующ[а-я]+|перечисленн[а-я]+",
  "қандай|қай|қайсы|қайсысы|кім|неше|қанша|нешеге|қайда|қашан|болып|табылады|деп|қалай|аталады|тең|және|мен|пен|бен|қала|қаласы|атаңыз|көрсетіңіз|таңдаңыз|анықтаңыз|табыңыз|есептеңіз|дұрыс|жауап|жауапты",
  "the|an|of|in|is|are|was|what|which|who|where|when|name|choose|select|find|correct|answer|city",
].join("|")})$`);
// Here the options, or a word given as an example, are the question itself: "Which number is greater?", "the case of the word ...".
const EXAMPLE = /(?<!\p{L})(?:слов|предложени|реч|корен|корн|суффикс|пристав|падеж|склонени|спряжени|сөз|сөйлем|түбір|жұрнақ|жалғау|септік|word|sentence|числ|дроб|значени|выражени|больш|меньш|лишн|сан|бөлшек|мән|өрнек|үлкен|кіші|артық|number|fraction|value|expression|great|larg|small|odd|рисун|картин|сурет|picture)/iu;
// What must be the same to the letter: quotes, numbers, signs, a minus or a ratio between numbers, abbreviations, names of points and variables.
const EXACT = /[«"“„][^»"”“]+[»"”“]|\d+(?:[.,]\d+)*|[+=<>≤≥≠×÷·*/^√%°²³]|(?<=[\dA-Za-z)]\s*)[-–—−:](?=\s*[\dA-Za-z(])|(?<!\p{L})(?:\p{Lu}{2,}|[A-Za-z]|(?<!^\s*|[.?!:]\s*)\p{Lu})(?!\p{L})/gu;

const lower = (text: string) => text.toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
// Case is the meaning in "Co" and "CO", "Mg" and "mg", "МВт" and "мВт", "витамин А": tiny Latin words, short abbreviations, mixed case, single capitals.
const CASED = /^(?:[A-Za-z]{1,2}|\p{Lu}{1,3}|.+\p{Lu}.*\p{Ll}.*|.*\p{Ll}.*\p{Lu}.*)$/u;
/** Lower case where a capital only begins a sentence or stresses a word. `start` is what stands before the first word of a sentence. */
const plain = (text: string) => text.replace(/\s+/g, " ").replace(/(^[^\p{L}\d]*|[.?!:][^\p{L}\d.?!:]*)?(\p{L}+)/gu, (_, start = "", word: string, at: number) => {
  // "Is the sun a star?" begins with a word; "Mg" alone or in a Russian sentence is a sign.
  const prose = /\p{Script=Cyrillic}/u.test(word) || !/\p{Script=Cyrillic}/u.test(text) && /(?:\p{L}+\P{L}+){2}\p{L}/u.test(text);
  const begins = (start || !at) && prose && /^\p{L}\p{Ll}*$/u.test(word);
  return start + (CASED.test(word) && !begins ? word : word.toLowerCase());
}).replace(/ё/g, "е");
/** Formulas without spaces, the rest in plain case; no full stop or question mark at the end. */
const flat = (text: string) => mathParts(text).map((part, i) => i % 2 ? `$${part.replace(/\s+/g, "")}$` : plain(part)).join("").trim().replace(/[\s.?!:…]+$/, "");
const list = (items: string[] = []) => items.map(flat).sort().join("\n");

function answerOf({ type, correct_answer, correct_answers, items = [], pairs = [], formula, variables, unit }: Question): string {
  if (type === "multiple_select") return list(correct_answers);
  if (type === "ordering") return items.map(flat).join("\n");
  if (type === "matching") return list(pairs.map(({ left, right }) => `${left} = ${right}`));
  return type === "problem" ? JSON.stringify([formula, variables, unit]) : flat(correct_answer);
}

function factsOf(question: Question) {
  const { type, options, items } = question, parts = mathParts(question.question);
  return {
    text: flat(question.question), answer: answerOf(question),
    // Other types may carry leftovers of any shape, which validation does not look at.
    choices: list(type === "ordering" ? items : ["multiple_choice", "multiple_select", "true_false"].includes(type) ? options : []),
    exact: parts.flatMap((part, i) => i % 2 ? [part.replace(/\s+/g, "")] : part.match(EXACT) ?? []),
    words: parts.flatMap((part, i) => i % 2 ? [] : plain(part.replace(EXACT, " ")).match(/\p{L}{2,}/gu) ?? []).filter(word => !FILLER.test(word)),
    // A statement to agree with, or a task with its own list, is the same only word for word.
    wordy: type === "short_answer" || type === "multiple_choice" && options!.length > 2,
    example: EXAMPLE.test(question.question),
  };
}
type Facts = ReturnType<typeof factsOf>;

/** One word in two forms: "Казахстан" and "Казахстана", "Қазақстан" and "Қазақстанның". */
function sameWord(a: string, b: string): boolean {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const longer = Math.max(a.length, b.length);
  return a === b || start >= 3 && start >= longer * 0.65 && longer - start <= (start < 7 ? 3 : 4);
}

function sameWords(a: string[], b: string[]): boolean {
  const rest = [...b];
  return a.length === b.length && a.every(word => {
    const at = rest.findIndex(other => sameWord(word, other));
    return at >= 0 && rest.splice(at, 1).length > 0;
  });
}

function compare(a: Facts, b: Facts): "same" | "conflict" | null {
  if (a.text === b.text) {
    if (a.answer === b.answer && (a.choices === b.choices || !a.example)) return "same";
    return a.choices && a.choices === b.choices ? "conflict" : null;
  }
  return a.answer === b.answer && a.wordy && b.wordy && !a.example && !b.example && a.words.length + a.exact.length > 1 &&
    a.exact.join("\n") === b.exact.join("\n") && sameWords(a.words, b.words) ? "same" : null;
}

function repeats(questions: Question[], numbers: number[]): Finding[] {
  const facts = questions.map(factsOf), used = new Set<number>();
  return facts.flatMap((fact, i) => {
    if (used.has(i)) return [];
    const twins = facts.flatMap((other, j) => {
      const kind = j > i && !used.has(j) && compare(fact, other);
      return kind ? [{ kind, j }] : [];
    });
    if (!twins.length) return [];
    twins.forEach(({ j }) => used.add(j));
    return [{ kind: twins.some(({ kind }) => kind === "conflict") ? "conflict" as const : "same" as const, numbers: [i, ...twins.map(({ j }) => j)].map(at => numbers[at]), total: questions.length }];
  });
}

function rightIsLongest(options: string[], right: number): boolean {
  const lengths = options.map(option => mathPlain(option)?.trim().length ?? NaN); // a formula too complex to measure fits no comparison
  const next = Math.max(...lengths.filter((_, i) => i !== right));
  return lengths[right] >= next * LONGER_TIMES && lengths[right] - next >= LONGER_BY;
}

function wrongLetters(questions: Question[]): Finding[] {
  const found = questions.map((question, i) => ({ ...fixQuestion(question), number: i + 1 })).filter(({ words }) => words.length);
  const typed = (type: Question["type"]) => found.filter(item => item.typed && item.question.type === type).map(({ number }) => number);
  return found.length ? [{ kind: "letters", numbers: found.map(({ number }) => number), total: questions.length, letters: {
    words: found.flatMap(({ number, words }) => words.map(word => ({ number, word }))), short: typed("short_answer"), dictation: typed("dictation"),
  } }] : [];
}

/** Whether there is anything to check: in a written work or a single question, only wrong letters. */
export const canCheck = (questions: Question[]) => questions.filter(({ type }) => !isWrittenType(type)).length > 1 || wrongLetters(questions).length > 0;

export function checkTest(questions: Question[]): TestCheck {
  const all = questions.map((question, index) => ({ question, number: index + 1 }));
  const ready = all.filter(({ question }) => !isWrittenType(question.type) && !questionProblem(question));
  const findings = [...wrongLetters(questions), ...repeats(ready.map(({ question }) => question), ready.map(({ number }) => number))];

  // With two options, "yes" and "no" among them, neither length nor place says much.
  const choices = ready.filter(({ question }) => question.type === "multiple_choice" && question.options!.length > 2).map(({ question, number }) => {
    const options = question.options!.map(lower).map(option => option.trim());
    return { number, options: question.options!, right: options.indexOf(lower(question.correct_answer).trim()) };
  });
  const longest = choices.filter(({ options, right }) => rightIsLongest(options, right));
  if (longest.length >= MIN_LONGEST && longest.length >= choices.length * LONGEST_SHARE) findings.push({ kind: "longest", numbers: longest.map(({ number }) => number), total: choices.length });
  for (const place of new Set(choices.map(({ right }) => right))) {
    const here = choices.filter(({ right }) => right === place);
    if (here.length >= MIN_PLACE && here.length >= choices.length * placeShare(choices.length)) findings.push({ kind: "position", numbers: here.map(({ number }) => number), total: choices.length, place });
  }

  for (const [kind, field] of [["explanation", "explanation"], ["topic", "skill_tag"]] as const) {
    const without = ready.filter(({ question }) => typeof question[field] !== "string" || !question[field].trim());
    if (without.length) findings.push({ kind, numbers: without.map(({ number }) => number), total: ready.length });
  }
  return { findings, skipped: all.filter(item => !ready.includes(item)).map(({ number }) => number) };
}
