import { scrambledOrder } from "./scramble";
import type { TestRow } from "./types";

/** `unsure`: the question may be unclear without its options, so the teacher decides. */
export type CrosswordWord = { word: string; clue: string; unsure?: boolean };
export type PlacedWord = CrosswordWord & { row: number; col: number; down: boolean; number: number };
export type Crossword = { rows: number; cols: number; placed: PlacedWord[]; left: string[] };

/** Fewer words make a poor crossword. */
export const MIN_WORDS = 5;
/** Cells along a side: on A4 portrait a cell stays wide enough (7.5 mm) to write a letter in. */
export const MAX_SIDE = 24;

// One alphabet per word: a Latin "a" typed inside a Cyrillic word would make a false crossing.
const WORD = /^(?:[А-ЯЁӘҒҚҢӨҰҮҺІ]{3,14}|[A-Z]{3,14})$/;
// Signs that a question needs its options, a picture or a text. Looked up in a clue reduced to words with single spaces,
// so a space here is the edge of a word: "емес" must not be found in "немесе".
const UNSURE = new RegExp(` (?:${[
  "(из|среди) (перечисл|предлож|следующ|указан|приведен|данных|них )|(как(ой|ая|ое|ие)|что|кто) из |выберите|лишн(ее|ий|юю|яя) |не (явля|относ|вход)|в каком (слове|ряду|предложении|варианте) ",
  "(на|по) (рисунк|картинк|фото |фотограф|схем|диаграмм|график|изображени)|(в|по|из) (данно[а-я]+ |этого |этом )?(тексте|тексту|текста|отрывк)",
  "төмендегі|келтірілген|берілген (сөз|нұсқа)|берілгендер|аталғандар|ұсынылған|қайсы|таңда(ңыз|ңдар|п) |артық сөз|жатпайды|емес ",
  "сурет(те|тен|тегі) |сызбада|диаграммада|графикте|кестеде|мәтін(де|нен| бойынша)|үзінді(де|ден)",
  "of (the following|these|those) |(choose|select|listed|odd one|shown|not an?|(in|to|from) the (picture|image|figure|diagram|graph|text|passage|extract)) ",
].join("|")})`, "i");

const tidy = (text: unknown) => String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
/** For comparing: many people write "е" for "ё". */
const fold = (text: string) => text.toUpperCase().replace(/Ё/g, "Е");

/** One-word answers of every variant, each answer and each question once; those with an unsure clue come last. */
export function crosswordWords(variants: TestRow["variants"]): CrosswordWord[] {
  const seen = new Set<string>();
  return Object.values(variants ?? {}).flatMap(variant => variant?.questions ?? []).flatMap(question => {
    if (question?.type !== "short_answer" && question?.type !== "multiple_choice") return [];
    // A Latin "i" is often typed for the Kazakh "і".
    const word = tidy(question.correct_answer).toUpperCase().replace(/\.$/, "").replace(/I/g, (letter, _, all) => /[А-Я]/.test(all) ? "І" : letter);
    const clue = tidy(question.question);
    const asked = ` ${fold(clue).replace(/[^\p{L}]+/gu, " ").trim()} `;
    // A formula cannot be printed as a clue, and a clue that names its own answer gives it away.
    if (!WORD.test(word) || !clue || /[$√]/.test(clue) || asked.includes(` ${fold(word)} `)) return [];
    return [{ word, clue, unsure: UNSURE.test(asked) }];
  }).sort((a, b) => Number(a.unsure) - Number(b.unsure)).filter(({ word, clue }) => {
    const keys = [fold(word), `? ${fold(clue)}`];
    return !keys.some(key => seen.has(key)) && keys.every(key => seen.add(key));
  });
}

type Slot = { word: string; row: number; col: number; down: boolean };
type Box = { top: number; left: number; bottom: number; right: number };

const WIDTH = 2 * MAX_SIDE + 2; // The first word starts in the middle, so no word can reach the edge.
const sides = (box: Box) => [box.bottom - box.top + 1, box.right - box.left + 1];

/** Puts each word where it crosses most and widens the grid least; words without a place are tried again after the others. */
function arrange(words: string[]): { slots: Slot[]; box: Box } {
  const cells = new Array<string>(WIDTH * WIDTH).fill("");
  const places = new Map<string, number[]>();
  const slots: Slot[] = [];
  let box: Box = { top: MAX_SIDE, left: MAX_SIDE, bottom: MAX_SIDE, right: MAX_SIDE };
  const widened = ({ word, row, col, down }: Slot): Box => ({
    top: Math.min(box.top, row), left: Math.min(box.left, col),
    bottom: Math.max(box.bottom, down ? row + word.length - 1 : row), right: Math.max(box.right, down ? col : col + word.length - 1),
  });

  /** How many words the slot crosses; 0 when it would touch or overlap another word wrongly. */
  function crossings({ word, row, col, down }: Slot): number {
    const step = down ? WIDTH : 1;
    const side = down ? 1 : WIDTH;
    const start = row * WIDTH + col;
    if (cells[start - step] || cells[start + word.length * step]) return 0;
    let count = 0;
    for (let i = 0; i < word.length; i += 1) {
      const at = start + i * step;
      if (cells[at]) {
        // Two filled cells in a row belong to a word that already runs this way.
        if (cells[at] !== word[i] || cells[at + step] && i + 1 < word.length) return 0;
        count += 1;
      } else if (cells[at - side] || cells[at + side]) return 0;
    }
    return count;
  }

  function bestSlot(word: string): Slot | null {
    let best: Slot | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < word.length; i += 1) for (const at of places.get(word[i]) ?? []) for (const down of [false, true]) {
      const slot = { word, row: Math.floor(at / WIDTH) - (down ? i : 0), col: at % WIDTH - (down ? 0 : i), down };
      const [rows, cols] = sides(widened(slot));
      if (rows > MAX_SIDE || cols > MAX_SIDE) continue;
      const crossed = crossings(slot);
      const score = crossed * 30 - rows * cols - Math.abs(rows - cols);
      if (crossed && score > bestScore) { best = slot; bestScore = score; }
    }
    return best;
  }

  function put(slot: Slot) {
    box = widened(slot);
    slots.push(slot);
    [...slot.word].forEach((letter, i) => {
      const at = slot.row * WIDTH + slot.col + i * (slot.down ? WIDTH : 1);
      if (!cells[at]) places.set(letter, [...places.get(letter) ?? [], at]);
      cells[at] = letter;
    });
  }

  put({ word: words[0], row: MAX_SIDE, col: MAX_SIDE, down: false });
  let waiting = words.slice(1);
  for (let before = Infinity; waiting.length < before;) {
    before = waiting.length;
    waiting = waiting.filter(word => { const slot = bestSlot(word); if (slot) put(slot); return !slot; });
  }
  return { slots, box };
}

/** The same words always give the same crossword: most words first, then the smallest grid. */
export function buildCrossword(words: CrosswordWord[]): Crossword {
  const clues = new Map(words.map(({ word, clue }) => [word, clue]));
  const sorted = [...clues.keys()].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  // Fewer tries for many words keep it quick. The starts are spread over the list, because a word may share no letters with the rest.
  const tries = Math.max(12, Math.min(80, Math.round(2000 / sorted.length)));
  let best: ReturnType<typeof arrange> | null = null;
  let bestArea = 0;
  for (let i = 0; sorted.length && i < tries; i += 1) {
    const first = sorted[Math.floor(i * sorted.length / tries)];
    const rest = sorted.filter(word => word !== first);
    const found = arrange([first, ...i % 2 ? scrambledOrder(rest, String(i)) : rest]);
    const [rows, cols] = sides(found.box);
    if (!best || found.slots.length > best.slots.length || found.slots.length === best.slots.length && rows * cols < bestArea) { best = found; bestArea = rows * cols; }
  }
  if (!best) return { rows: 0, cols: 0, placed: [], left: [] };
  const { slots, box } = best;
  const [rows, cols] = sides(box);
  const starts = [...new Set(slots.map(slot => slot.row * WIDTH + slot.col))].sort((a, b) => a - b);
  const placed = slots.map(slot => ({
    word: slot.word, clue: clues.get(slot.word)!, row: slot.row - box.top, col: slot.col - box.left, down: slot.down,
    number: starts.indexOf(slot.row * WIDTH + slot.col) + 1,
  })).sort((a, b) => a.number - b.number);
  return { rows, cols, placed, left: sorted.filter(word => !slots.some(slot => slot.word === word)) };
}
