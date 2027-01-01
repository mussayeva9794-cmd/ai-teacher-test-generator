import { correctText } from "./answer-format";
import type { Dictionary } from "./i18n/dictionaries";
import { mathParts } from "./math-parts";
import { choiceLabel, correctLabel, matchChoices, scrambledItems } from "./print-sheet";
import { instantiateProblem } from "./problem";
import { isWrittenType, questionProblem } from "./question-validation";
import type { Question } from "./types";

// Cards to cut out: a question on the front, its answer on the back.

/** `note` says what to do with `question`, `lines` are the options. */
export type Card = { number: string; note?: string; question: string; lines: string[]; answer: string[] };
/** Rows of cards on a sheet (two in a row) and the letter size of the front and the back. */
export type CardFit = { rows: number; sizes: [front: number, back: number] };
/** One printed page; `null` is an empty place. */
export type CardPage = { rows: number; backs: boolean; faces: ({ card: number; back: boolean } | null)[] };

/** Small cards first: a long question gets a card of double height, then of the whole sheet. */
export const CARD_ROWS = [4, 2, 1];
/** Letter sizes in mm, from about 16 pt down to 10 pt. */
export const CARD_SIZES = [5.6, 4.9, 4.3, 3.8, 3.4];

/** Words up to 34 letters fit a card in small letters; longer ones and links may be broken with a hyphen. Formulas stay as they are. */
export const breakable = (text: string) => mathParts(text).map((part, i) => i % 2 ? `$${part}$` : part.replace(/\S{35,}/g, word => word.replace(/.{12}(?=.{6})/gu, "$&\u00ad"))).join("");

/** Cards of one variant (each matching pair is a card) and the numbers of the questions that cannot become one. */
export function questionCards(questions: Question[], variant: string, s: Dictionary): { cards: Card[]; written: number[]; unfinished: number[] } {
  const all = questions.map((question, i) => ({ question, number: i + 1 }));
  const fits = all.filter(({ question }) => !isWrittenType(question.type) && !questionProblem(question));
  const lettered = (items: string[] = []) => items.map((item, i) => `${choiceLabel(s.print.letters, i)}) ${item}`);
  return {
    written: all.filter(({ question }) => isWrittenType(question.type)).map(({ number }) => number),
    unfinished: all.filter(item => !isWrittenType(item.question.type) && !fits.includes(item)).map(({ number }) => number),
    cards: fits.flatMap(({ question, number }): Card[] => {
      // The same numbers as in the printed test and its key.
      const q = instantiateProblem(question, `print:${variant}:${question.id}`);
      const card = { number: String(number), question: q.question, lines: lettered(q.options), answer: [correctLabel(q, s.print.letters)] };
      switch (q.type) {
        case "matching": {
          // "Match the items" alone does not say what is asked about the left item, so every card shows all the choices.
          const choices = matchChoices(q);
          return q.pairs!.map(({ left, right }, i) => ({ number: `${number}.${i + 1}`, note: q.question, question: left, lines: lettered(choices), answer: [lettered(choices)[choices.indexOf(right)]] }));
        }
        case "ordering": {
          const shown = scrambledItems(q);
          return [{ ...card, note: s.cards.order, lines: lettered(shown), answer: q.items!.map((item, i) => `${i + 1}. ${lettered(shown)[shown.indexOf(item)]}`) }];
        }
        case "multiple_select": return [{ ...card, note: s.print.selectAllSheetHint }];
        case "true_false": return [{ ...card, lines: [q.options!.join(" / ")], answer: [correctText(q)] }];
        case "problem": return [{ ...card, lines: q.unit ? [s.math.unitIs(q.unit)] : [] }];
        default: return [card];
      }
    }),
  };
}

/**
 * The smallest card and the largest letters for each card; null when even a whole sheet is too small.
 * `fits` measures every face (front, back, front, back...) at the given size.
 */
export function fitCards(count: number, fits: (rows: number, size: number) => boolean[]): (CardFit | null)[] {
  const result = new Array<CardFit | null>(count).fill(null);
  for (const rows of CARD_ROWS) {
    if (result.every(Boolean)) break;
    const sizes: number[] = [];
    for (const size of CARD_SIZES) fits(rows, size).forEach((ok, face) => { if (ok) sizes[face] ??= size; });
    result.forEach((fit, i) => { if (!fit && sizes[2 * i] && sizes[2 * i + 1]) result[i] = { rows, sizes: [sizes[2 * i], sizes[2 * i + 1]] }; });
  }
  return result;
}

/** Pages in printing order. Folded: both faces side by side. Two-sided: questions, then their answers with left and right swapped, as the paper is turned over its long edge. */
export function cardPages(fits: (CardFit | null)[], fold: boolean): CardPage[] {
  return CARD_ROWS.flatMap(rows => {
    const group = fits.flatMap((fit, card) => fit?.rows === rows ? [card] : []);
    const perPage = fold ? rows : rows * 2;
    return Array.from({ length: Math.ceil(group.length / perPage) }, (_, i) => group.slice(i * perPage, (i + 1) * perPage)).flatMap((part): CardPage[] => {
      if (fold) return [{ rows, backs: false, faces: part.flatMap(card => [{ card, back: false }, { card, back: true }]) }];
      const fronts = part.length % 2 ? [...part, null] : part;
      const side = (back: boolean, cards: (number | null)[]) => ({ rows, backs: back, faces: cards.map(card => card === null ? null : { card, back }) });
      return [side(false, fronts), side(true, fronts.map((_, at) => fronts[at ^ 1]))];
    });
  });
}
