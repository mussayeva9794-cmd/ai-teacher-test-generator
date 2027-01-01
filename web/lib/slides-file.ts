import type { Question, TestRow, TestVariant } from "./types";
import { INTL_LOCALES, type Locale } from "./i18n/config";
import { dictionaries, type Dictionary } from "./i18n/dictionaries/index";
import { formulaText } from "./docx-math";
import { distinctTopic, variantLabel } from "./labels";
import { mathParts } from "./math-parts";
import { GAP, HEIGHT, LINE, TOP, WIDTH, pptx, type Block, type Slide } from "./pptx";
import { answerRow, choiceLabel, correctLabel, matchChoices, scrambledItems } from "./print-sheet";

// A test as a PowerPoint presentation: a slide for each question and, with the key, a slide with its answer after it.
/** Letter sizes in points: the largest one that fits is used. A longer text goes over several slides. */
const SIZES = [44, 36, 32, 28, 24, 20];
const SPLIT_SIZE = 24;
// LaTeX that nobody put between dollar signs.
const BARE_LATEX = /\\(?:[A-Za-z]+(?:\{(?:[^{}]|\{[^{}]*\})*\})+|(?:times|cdot|div|pm|leq?|geq?|neq?|approx|infty|circ|pi|alpha|beta)(?![A-Za-z]))/g;
const plain = (text: string) => mathParts(text).map((part, i) => i % 2 ? formulaText(part) : part.replace(BARE_LATEX, formulaText)).join("").replace(/\s+/g, " ").trim();
/** Every line of the text is a paragraph of its own. */
const lines = (text: string, look: Omit<Block, "cells"> = {}): Block[] =>
  text.split(/[\r\n\v\f\u2028\u2029]+/).map(plain).filter(Boolean).map(line => ({ ...look, cells: [line] }));

/** The width of a text in Arial as a part of its letter size, rounded up. */
const widthOf = (text: string) => [...text.trimEnd()].reduce((sum, letter) =>
  sum + (letter === " " ? 0.28 : /[\p{Lu}жмфшщыюmw@%]|[^\u0000-\u04FF–—«»“”„’…]/u.test(letter) ? 0.9 : 0.56), 0);

/** The text as the slide will break it into lines; a word wider than the line is broken too. */
function wrap(text: string, width: number): string[] {
  const result = [""];
  for (const piece of (text.match(/\S+\s*/g) ?? []).flatMap(word => widthOf(word) > width ? [...word] : [word])) {
    if (widthOf(result.at(-1)! + piece) > width) result.push("");
    result[result.length - 1] += piece;
  }
  return result;
}
const wrapped = ({ cells, bold }: Block, size: number) => cells.map(text => wrap(text, (WIDTH / cells.length - 12) / size / (bold ? 1.08 : 1)));
const longest = (cells: string[][]) => Math.max(...cells.map(rows => rows.length));
const heightOf = (rows: number, size: number) => (rows * LINE + GAP) * size;
const total = (blocks: Block[], size: number) => blocks.reduce((sum, block) => sum + heightOf(longest(wrapped(block, size)), size), 0);
const fitting = (blocks: Block[], height = HEIGHT, sizes = SIZES) => sizes.find(size => total(blocks, size) <= height);

/** Blocks shared out between slides; only a long paragraph is broken. */
function split(blocks: Block[]): Block[][] {
  const pages: Block[][] = [[]];
  let left = HEIGHT;
  for (const block of blocks) {
    let rest = wrapped(block, SPLIT_SIZE);
    while (longest(rest)) {
      const room = Math.floor((left / SPLIT_SIZE - GAP) / LINE);
      if (longest(rest) > room && (room < 3 || longest(rest) < 6)) { pages.push([]); left = HEIGHT; continue; }
      pages.at(-1)!.push({ ...block, cells: rest.map(text => text.slice(0, room).join("").trim()) });
      left -= heightOf(Math.min(room, longest(rest)), SPLIT_SIZE);
      rest = rest.map(text => text.slice(room));
    }
  }
  return pages;
}
function slidesOf(title: string, blocks: Block[]): Slide[] {
  const size = fitting(blocks) ?? SPLIT_SIZE;
  const pages = fitting(blocks) ? [blocks] : split(blocks);
  return pages.map((page, i) => ({
    title: pages.length > 1 ? `${title} (${i + 1}/${pages.length})` : title,
    blocks: page, size, tableTop: TOP + total(page.filter(block => block.cells.length === 1), size),
  }));
}

/** What stands under the question; the right answer only with `withKey`. */
function details(question: Question, s: Dictionary, withKey: boolean): Block[] {
  const { letters } = s.print;
  const right = { bold: true, color: "accent2" } as const;
  const hint = (text: string) => lines(text, { color: "tx2" });
  const lettered = (texts: string[] = []) => texts.map((text, i) => `${choiceLabel(letters, i)}) ${text}`);
  const row = answerRow(question, letters);
  const options = (texts: string[] = []) => texts.flatMap((text, i) => lines(text, withKey && row.kind === "choice" && row.marked.includes(i) ? right : {}));
  // Said in words too: a pale projector may lose the colour.
  const key = (answer = correctLabel(question, letters)) => withKey && answer.trim() ? lines(`${s.testPage.correct}: ${answer}`, right) : [];
  switch (question.type) {
    case "multiple_choice": return [...options(lettered(question.options)), ...key()];
    case "multiple_select": return [...hint(s.print.selectAllSheetHint), ...options(lettered(question.options)), ...key()];
    case "true_false": return [...options(question.options), ...key(question.correct_answer)];
    case "ordering": {
      const shown = scrambledItems(question);
      return [...hint(s.cards.order), ...options(lettered(shown)), ...key(question.items?.map(item => choiceLabel(letters, shown.indexOf(item))).join(", "))];
    }
    case "matching": return [...hint(s.print.matchHint), ...key(), ...lettered(matchChoices(question)).map((choice, i) => ({ cells: [`${i + 1}. ${question.pairs![i].left}`, choice].map(plain) }))];
    case "problem": return [...hint(question.unit ? s.math.unitIs(question.unit) : ""), ...key()];
    // Copying is the only dictation whose text students see. An essay's answer is the teacher's own notes.
    case "dictation": return question.dictation_mode === "copy" ? lines(question.correct_answer) : key();
    case "essay": return hint((question.criteria ?? []).map(item => `${item.name} (${s.written.points(item.points)})`).join(" · "));
    default: return key();
  }
}

/** The chosen variants one after another, each from its own title slide. Without the key nothing of the answers is written. */
export function slidesFile(test: Pick<TestRow, "title" | "topic" | "grade_level" | "variants">, sheets: { name: string; variant: TestVariant }[], withKey: boolean, locale: Locale): Blob {
  const s = dictionaries[locale];
  const title = plain(test.title);
  const slides = sheets.flatMap(({ name, variant }) => {
    const about = [
      ...lines(Object.keys(test.variants).length > 1 ? variantLabel(name, s) : "", { bold: true }),
      ...lines([distinctTopic(test.topic, test.title), test.grade_level?.trim()].filter(Boolean).join(" · "), { color: "tx2" }),
    ];
    const rules = lines(variant.instructions ?? "");
    const size = fitting([...about, ...rules], 190, [24, 20]);
    const cover = { title, blocks: size ? [...about, ...rules] : about, size: size ?? 20, coverSize: fitting([{ cells: [title], bold: true }], 220, [48, 40, 32, 24]) ?? 20 };
    return [cover, ...(size ? [] : slidesOf(variantLabel(name, s), rules)), ...variant.questions.flatMap((question, i) => {
      const [asked, answer] = [false, true].map(answered => [...lines(question.question, { bold: true }), ...details(question, s, answered)]);
      const explained = [...answer, ...lines(question.explanation ?? "")];
      const shown = withKey && answer.length > asked.length ? slidesOf(s.cards.answer(String(i + 1)), fitting(explained) ? explained : answer) : [];
      return [...slidesOf(s.cards.question(String(i + 1)), asked), ...shown];
    })];
  });
  return pptx(title, slides, INTL_LOCALES[locale]);
}
