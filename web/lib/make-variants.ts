import { scrambledItems } from "./print-sheet";
import { seededRandom, withProblemNumbers } from "./problem";
import { isWrittenType } from "./question-validation";
import type { Question, TestVariant } from "./types";

// Variants B, C and D made from the only variant of a test, without AI: the same questions in another order.
// Answers are stored as texts, never as places, so a shuffled question keeps its right answer.

/** Lower case, single spaces around every word and separating comma; a decimal such as 1,5 stays one word. */
const words = (text: string) => ` ${text.toLowerCase().replace(/ё/g, "е").replace(/&/g, " and ").replace(/,(?!\d)/g, " , ").replace(/\.(?!\d)/g, " ").replace(/[^\p{L}\p{N},.]+/gu, " ").trim()} `;

// An option about the other options ("all of the above", "A and B") only makes sense in its place.
const LETTER = "(?:[a-fа-дәғ]|\\d)";
const ABOUT_OPTIONS = new RegExp([
  " вс[ея] (?:из )?(?:[а-я]+ )?(?:перечисл|вышеперечисл|указан|вышеуказан|назван|предложен|приведен|вариант|ответ|утвержд|выше|верн|правильн|подход)|перечисленн|вышеуказанн| предыдущ",
  " вс[ея] (?:два|две|три|четыре|пять|они|эти|вместе) | (?:верны?|правильны?|подход[а-я]+) вс[ея] ",
  " (?:оба|обе|обоих|обеих) | ни (?:один|одна|одно|одного|одной|то|тот|та) |(?:ничего|ничто|никакой|никакая) из | и то (?:, )?и | перв[а-я]+ (?:и|два|две) ",
  " нет (?:верн|правильн|подходящ|ответ)|(?:верн|правильн)[а-я]+ (?:ответ|вариант)[а-я]* нет | друг(?:ой|ие) (?:ответ|вариант)| все остальн",
  " барлығы | барлық (?:жауап|нұсқа)| бәрі | (?:екеуі|үшеуі|төртеуі|бесеуі) | екі (?:жауап|нұсқа)| ешқайсы| ешбір| аталған| жоғарыда| алдыңғы | дұрыс (?:жауа[пб]|нұсқа)[а-яәғқңөұүһі]* жоқ | басқа жауап",
  " (?:all|none|both|neither|either|any) of | all (?:above|answers|options|are|correct|these|two|three|four|five)| none | both | neither | the above | no (?:correct|right) answer",
  ` ${LETTER} (?:,|и|или|және|немесе|мен|пен|бен|and|or|nor) ${LETTER} | (?:только|тек|only) ${LETTER} `,
].join("|"));
// "Yes" and "no" typed as ordinary options are a true/false question too.
const YES_NO = /^ (?:да|нет|верно|неверно|иә|жоқ|дұрыс|бұрыс|дұрыс емес|yes|no|true|false) $/;
// The question, an option or the explanation names an option by its letter: "ответ B", "B нұсқасы", "the correct one is B".
const NAMES_LETTER = /(?:[Вв]ерн|[Пп]равильн|[Дд]ұрыс|[Пп]од букв|[Вв]ариант|[Оо]твет|[Пп]ункт|[Oo]ption|[Aa]nswer|[Cc]hoice|[Нн]ұсқа|[Жж]ауа[пб])\p{L}*\s*[:—–-]?\s*[«"(]?[A-FА-Е](?!\p{L})|(?:[Cc]orrect|[Rr]ight|[Oo]ne|[Aa]nswer|[Oo]ption|[Cc]hoice) is:? [«"(]?[A-F](?!\p{L})|(?:^|[^\p{L}])[A-FА-Е] (?:нұсқа|жауа[пб])/u;

// A question that leans on the one before it, or on a text given above, stays right after it.
const PREVIOUS = / предыдущ| алдыңғы | previous /;
const LEANS = new RegExp(`${PREVIOUS.source}|${/ (?:текст(?:а|е|у|ом)?|отрыв(?:ок|к[а-я]+)|мәтін(?!дік)|үзінді|texts? |passage|extract)/.source}`);
// A question that names others by number would point at wrong ones, so then the questions keep their order.
const NAMES_NUMBER = / (?:вопрос|задани|задач|question|task|сұрақ|тапсырма)[а-яa-zәғқңөұүһі]* \d| \d+ (?:[а-яәғқңөұүһі]{1,3} )?(?:сұрақ|тапсырма|вопрос|задани)/;

/** The question cannot be asked alone: it needs the one before it, or one it names by number. */
export const leansOnOther = (question: string) => PREVIOUS.test(words(question)) || NAMES_NUMBER.test(words(question));

const MIN_QUESTIONS = 2;
const TRIES = 40;

function shuffled<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function keepsOptionOrder({ type, options = [], question, explanation }: Question): boolean {
  return type === "true_false" || !options.length || options.every(option => YES_NO.test(words(option))) ||
    options.some(option => ABOUT_OPTIONS.test(words(option))) ||
    [question, explanation ?? "", ...options].some(text => NAMES_LETTER.test(text));
}

function shuffledVariant(source: TestVariant, suffix: string, random: () => number): TestVariant {
  const blocks: number[][] = [];
  source.questions.forEach(({ question }, i) => {
    if (i && LEANS.test(words(question))) blocks.at(-1)!.push(i); else blocks.push([i]);
  });
  const fixed = source.questions.some(({ question }) => NAMES_NUMBER.test(words(question)));
  const order = (fixed ? blocks : shuffled(blocks, random)).flat();
  const questions = order.map(i => {
    const question = structuredClone(source.questions[i]);
    // Items of an ordering question are its answer; paper and screen mix them by the id, so a new id mixes them anew.
    return {
      ...question, id: `${question.id}-${suffix}`,
      ...(question.options && !keepsOptionOrder(question) ? { options: shuffled(question.options, random) } : {}),
      ...(question.pairs ? { pairs: shuffled(question.pairs, random) } : {}),
    };
  });
  const { assessment } = source;
  // Table rows name questions by place, so they follow them; a row without a question stays as it is.
  const rows = assessment?.rows.map(row => ({ ...row, task: order.indexOf(row.task - 1) + 1 || row.task })).sort((a, b) => a.task - b.task);
  return { ...structuredClone(source), questions, ...(assessment && rows ? { assessment: { ...assessment, rows } } : {}) };
}

/** What a student sees at each place of the printed variant. */
const face = (name: string, variant: TestVariant) => withProblemNumbers(variant, `print:${name}`).questions
  .map(question => JSON.stringify([question.question, question.options, question.pairs, scrambledItems(question)]));

/**
 * All four variants, A being the given one, or null when there is nothing to make: a written work, a single
 * question, or too few to get four different variants. The same questions always give the same result.
 */
export function makeVariants(source: TestVariant): Record<string, TestVariant> | null {
  if (source.questions.length < MIN_QUESTIONS || source.questions.some(({ type }) => isWrittenType(type))) return null;
  const random = seededRandom(JSON.stringify(source.questions));
  const variants: Record<string, TestVariant> = { "Variant A": source };
  const faces = [face("Variant A", source)];
  for (const letter of ["B", "C", "D"]) {
    const name = `Variant ${letter}`;
    let best: { variant: TestVariant; seen: string[]; same: number } | null = null;
    // Of several tries, the one with the fewest questions looking the same at the same place as in an earlier variant.
    for (let i = 0; i < TRIES && best?.same !== 0; i += 1) {
      const variant = shuffledVariant(source, `v${letter.toLowerCase()}`, random);
      const seen = face(name, variant);
      const matches = faces.map(other => seen.filter((text, place) => text === other[place]).length);
      const same = matches.reduce((sum, count) => sum + count, 0);
      if (!matches.includes(seen.length) && (!best || same < best.same)) best = { variant, seen, same };
    }
    if (!best) return null;
    variants[name] = best.variant;
    faces.push(best.seen);
  }
  return variants;
}
