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
const INDEXED = /^[a-zA-Z]\p{Script=Cyrillic}+$/u;
// What usually stands after a letter in physics and chemistry, in Russian and Kazakh: its index, a substance, "Xғасыр", "xтің".
const INDEX = new RegExp(`^(?:${[
  "пл|кр|ср|тр|вн|вх|эл|св|кз|хх|кин|пот|кип|плав|атм|абс|общ|нач|кон|мех|пол|полез|затр|затрач|макс|мин|ном|крит|равн|рез|эфф?|ид|тяж|упр|сопр|внеш|внут|внутр|наруж|насыщ|нас|возд|жид|тв|изл|иониз|инд|дисс|гидр|мол|раств|центр|цел|пост|перем|конеч|исп|отн|мгн|вых|пад|пар|усил|инерц|реакц|давл|двиг|нагр|охл|испар|конд|смеси|торм|разг|встр|маятника|пружины",
  "(?:кинетич|потенциальн|механич|полезн|полн|затраченн|атмосферн|абсолютн|общ|начальн|конечн|средн|внешн|внутренн|критич|молярн|удельн|максимальн|минимальн)[а-я]*",
  "кипения|плавления|испарения|конденсации|трения|тяжести|упругости|сопротивления|связи|покоя|ионизации|выхода|равновесия|центра|вершины|тела|груза|газа|тока|цепи|лампы|резистора|ядра|атома|молекулы|электрона|протона|нейтрона|фотона|вещества|раствора|земли|луны|солнца|планеты|звезды",
  "вод[аы]|льда|пара|воздуха|жидкости|спирта|масла|нефти|керосина|бензина|ртути|меди|стали|свинца|алюминия|железа|олова|цинка|золота|серебра|чугуна|латуни|стекла|кирпича|молока",
  "кинет|кинетикалық|потенц|потенциалдық|толық|пайд|пайдалы|жалп|жалпы|орт|орташа|баст?|бастапқы|соң|соңғы|механикалық|атмосфералық|абсолют|абсолюттік|сырт|сыртқы|іш|ішкі|қайнау|балқу|булану|үйк|үйкеліс|серп|серпімділік|ауырлық|тең|байланыс|шығу",
  "су|судың|ауа|мұз|мұздың|газ|бу|темір|мыс|қорғасын|алюминий|сынап|дене|дененің|жер|жердің|күн|күннің",
  "век[а-я]*|класс[а-я]*|четверт[а-я]*|ғасыр[а-яәғқңөұүһі]*|тоқсан[а-яәғқңөұүһі]*|сынып[а-яәғқңөұүһі]*|[ндт][ыі]ң",
].join("|")})$`, "i");
// Every letter of "Cахар" is in both alphabets, but so it is in "KОН", "HСООН", "AВС", "Oху" and "cос".
const UNCLEAR = /^(?:[A-Z][СНОКРВІ]+|\p{Lu}{1,4}|[oOxXyY][хоу]+|[cC]ос)$/u;
// An answer with a digit or a sign between numbers is notation; a dictation may well hold a date.
const NOTATION = { short_answer: /[\d=+*/^<>≤≥≈≠·×÷√−]/, dictation: /[=+*/^<>≤≥≈≠·×÷√−]/ };

const textOf = (value: unknown): string => typeof value === "string" ? value : value && typeof value === "object" ? Object.values(value).map(textOf).join(" \n") : "";
/** An English text: only there "applе" is surely an English word, and not "в Zoomе" with a Russian ending. */
function isLatin(text: string): boolean {
  const words = mathParts(text).flatMap((part, i) => i % 2 ? [] : part.match(/[\p{L}\p{M}]+/gu) ?? []);
  return words.every(word => LATIN.test(word)) && words.some(word => word.length > 1 && !CYRILLIC.test(word));
}

/** `latin`: the word stands in an English text. `strict`: the student types it, so one wrong first letter ("Aстана") counts too. */
type Place = { latin: boolean; strict: boolean };

/** Whether "Aстана" or "Eкин" is to be left as a sign with its index. */
const isSign = (word: string, strict: boolean) => SIGN.test(word) && !(strict && INDEXED.test(word) && (VOWEL.test(word.slice(1)) || ALL_CAPITALS.test(word)) && !INDEX.test(word.slice(1)));

/** The word in one alphabet, or the word itself when it is not certain which letters are wrong. */
function fixWord(word: string, { latin: amongLatin, strict }: Place): string {
  const letters = [...word.replace(/\p{M}/gu, "")];
  const latin = letters.filter(letter => LATIN.test(letter)), cyrillic = letters.filter(letter => CYRILLIC.test(letter));
  if (!latin.length || !cyrillic.length || latin.length + cyrillic.length < letters.length || !ONE_CASE.test(word)) return word;
  const swap = (table: Record<string, string>) => word.replace(/./gu, letter => table[letter] ?? letter);
  if (cyrillic.some(letter => !TO_LATIN[letter])) {
    const table = RUSSIAN.test(word) ? { ...TO_CYRILLIC, Y: "У" } : TO_CYRILLIC;
    return latin.every(letter => table[letter]) && !isSign(word, strict) && (ALL_CAPITALS.test(word) || VOWEL.test(swap(table))) ? swap(table) : word;
  }
  if (strict && !amongLatin && INDEXED.test(word) && TO_CYRILLIC[word[0]] && !isSign(word, strict) && !UNCLEAR.test(word)) return swap(TO_CYRILLIC);
  if (latin.every(letter => TO_CYRILLIC[letter]) || ALL_CAPITALS.test(word)) return word;
  const fixed = swap(TO_LATIN);
  return VOWEL.test(fixed) && !LATIN_SIGN.test(fixed) && !INDEXED.test(word) && (amongLatin || LATIN.test(letters.at(-1)!)) ? fixed : word;
}

/** The text with every word in one alphabet; `found` hears each word that had to change. */
export function fixText(text: string, found?: (word: string) => void, place: Place = { latin: isLatin(text), strict: false }): string {
  return mathParts(text).map((part, i) => i % 2 ? `$${part}$` : part.replace(CHUNK, chunk => NOT_PROSE.test(chunk) ? chunk : chunk.replace(WORD, word => {
    const fixed = fixWord(word, place);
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
  // One field is too little to tell the language: the option "Zoomе" belongs to a Russian question.
  const latin = isLatin(textOf([question.question, options, question.correct_answer, question.correct_answers, question.pairs, question.items,
    question.explanation, question.skill_tag, question.criteria, question.source_reference, question.unit]));
  const fix = <T,>(value: T, strict = false) => (typeof value === "string" ? fixText(value, word => words.add(word), { latin, strict }) : value) as T;
  const fixFields = <T extends object>(list: T[] | undefined, ...fields: (keyof T)[]) => {
    if (Array.isArray(list)) for (const item of list) if (item && typeof item === "object") for (const field of fields) item[field] = fix(item[field]);
  };
  let typed = false;
  fixFields([question], "question", "explanation", "skill_tag");
  if (type === "matching") fixFields(question.pairs, "left", "right");
  if (type === "ordering" && Array.isArray(question.items)) question.items = question.items.map(item => fix(item));
  if (type === "essay") fixFields(question.criteria, "name");
  if (Array.isArray(options)) {
    question.options = options.map(option => fix(option));
    // The key is the text of an option, perhaps in another case, so it becomes whatever its option has become.
    const fixKey = (key: string) => {
      const at = options.findIndex(option => normalized(option) === normalized(key));
      return at < 0 ? fix(key) : question.options![at] === options[at] ? key : question.options![at];
    };
    question.correct_answer = fixKey(question.correct_answer);
    if (Array.isArray(question.correct_answers)) question.correct_answers = question.correct_answers.map(fixKey);
  } else if (type !== "problem") {
    const byStudent = type === "short_answer" || type === "dictation";
    question.correct_answer = fix(question.correct_answer, byStudent && !NOTATION[type].test(question.correct_answer));
    typed = byStudent && question.correct_answer !== source.correct_answer;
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
