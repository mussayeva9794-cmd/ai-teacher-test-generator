import type { Question, TestVariant } from "./types";
import { MAX_QUESTIONS } from "./question-order";
import { questionProblem, type QuestionProblem } from "./question-validation";

// Turns questions pasted from Word into questions for the editor. The format is strict on
// purpose: whatever may be read in two ways is returned with the reason and its text.

type PasteProblem = QuestionProblem | "few_options" | "layout" | "extra_line" | "answer_unclear" | "over_limit";
type PastedQuestion = Pick<Question, "type" | "question" | "options" | "correct_answer" | "correct_answers">;
export type PasteResult = { questions: PastedQuestion[]; skipped: { block: number; text: string; problem: PasteProblem }[]; extra: number };
type Option = { mark: string; label: string; dot: string; text: string };
type Block = { raw: string[]; text: string[]; number: number; dot: string; options: Option[]; answer: string | null; broken?: "extra_line" | "answer_unclear" };

/** The longest text a new test is made from. */
export const MAX_PASTE_LENGTH = 100_000;
const MAX_OPTIONS = 6; // as many as the editor lets a teacher add
const NUMBER = /^(?:вопрос|сұрақ|question|№)?\s*(\d{1,3})\s*(\)|\.(?!\d))\s*(.*)$/iu;
const OPTION = /^(\*+|\+)?\s*([A-HА-ЗСНӘҒ])\s*([).])\s*(.*)$/iu;
const ANSWER = /^(?:(?:правильный|верный|дұрыс|correct)\s+)?(?:ответ|жауап|жауабы|answer)\s*[:–—-]\s*(.*)$/iu;
// "Ответ: B", "Ответы: 1-A" or "Ответ B" anywhere in a line.
const ANSWER_INSIDE = /(?<!\p{L})(?:ответ(?:ы|ов)?|жауа[пб](?:ы|тары?)?|answers?|ключи?|кілті?)(?:\s*[:=–—-]\s*\S|\s+[№(]*[\p{L}\d][).]*$)|:\s+\p{L}[).]?$/iu;
// "*text", "text*" and "+text" look like marks in a place where marks are not read.
const MISPLACED_MARK = /^\*.|.\*$|^\+\s*\p{L}{2}/u;

const tidy = (text: string) => text.replace(/\s+/g, " ");
// A Cyrillic "В" and a Latin "B" look the same, so they are the same label.
const fold = (letter: string) => "ABCEH"["АВСЕН".indexOf(letter.toUpperCase())] ?? letter.toUpperCase();
const ALPHABETS = ["ABCDEFGH", "АВСДЕFGH", "АБВГДЕЖЗ", "АӘБВГҒДЕ"].map(letters => [...letters].map(fold).join(""));

// lib/docx-read.ts writes what is read here.
export { ALPHABETS, ANSWER_INSIDE, OPTION, fold };

function splitBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let gap = false, style = ""; // "1." or "1)", as in the first number
  for (const raw of source.split(/\r\n|[\r\n\v\u2028]/)) {
    const line = raw.replace(/[\u200B\u00AD]/g, "").replace(/[^\S\u2029]{4,}/g, "   ").trim(); // long gaps make the patterns below slow
    const block = blocks.at(-1);
    if (!line) { gap = true; continue; }
    const kept = gap ? ["", raw] : [raw]; // with its blank line, so that leftovers are read the same way again
    const [number, option, answer] = [NUMBER, OPTION, ANSWER].map(pattern => pattern.exec(line));
    const hasOptions = Boolean(block?.options.length);
    const asks = !hasOptions && block?.text.at(-1)?.endsWith("?");
    // A title may stand right above a number; under an unnumbered question "1)" starts a list.
    const nextNumber = number && (!block || gap || (!hasOptions && !(asks && !block.number)) || block.broken || (number[2] === block.dot && +number[1] > block.number));
    // After a blank line these still belong to the options above, and make them unclear.
    const tail = option || ANSWER_INSIDE.test(line) || (hasOptions && /^\p{Ll}/u.test(line));

    if (!block || nextNumber || (gap && !tail)) {
      const [, digits = "0", dot = "", text = line] = nextNumber ? number : [];
      style ||= dot;
      // What follows a numbered question without options may be a part of it, such as a list.
      const apart = dot === style && (block?.dot === dot ? !block.broken && +digits > block.number && (gap || asks) : gap);
      const broken = block && !hasOptions && (block.number ? !apart : block.broken) ? "extra_line" : undefined;
      blocks.push({ raw: kept, text: text ? [tidy(text)] : [], number: +digits, dot, options: [], answer: null, broken });
    } else {
      block.raw.push(...kept);
      if (option && block.answer === null && !(gap && (hasOptions || !block.number))) {
        block.options.push({ mark: option[1]?.[0] ?? "", label: option[2], dot: option[3], text: option[4] });
      } else if (answer && hasOptions && block.answer === null && !gap) block.answer = answer[1];
      else if (!hasOptions && !option && !number) block.text.push(tidy(line));
      else block.broken ??= ANSWER_INSIDE.test(line) ? "answer_unclear" : "extra_line";
    }
    gap = false;
  }
  return blocks;
}

// Two columns in one line: "A) 3   C) 5". An initial as in "поэма А. Блока" counts only when its letter
// could be the next label or the one in the same row of another column.
function holdsLabel({ text, label }: Option, index: number, labels: string) {
  if (/\t|\s{3}|^\p{Lu}\.$/u.test(text) || /(?<!\p{L})[A-HА-ЗСНӘҒ]\s?\)/iu.test(text.replace(/\([^()]*\)/g, ""))) return true;
  const isUpper = (letter: string) => letter === letter.toUpperCase();
  const alphabets = ALPHABETS.filter((alphabet, i) => alphabet.startsWith(labels) || (i > 1 && !/[A-H]/i.test(label)));
  const inside = text.replace(/^(?:\p{Lu}\.\s*)+/u, "").matchAll(/(?<!\p{L})(\p{L})\.(?=\s*\S)/gu);
  return [...inside].some(([, letter]) => isUpper(letter) === isUpper(label) && !labels.includes(fold(letter)) && alphabets.some(alphabet => {
    const step = alphabet.indexOf(fold(letter)) - index;
    return step === 1 || (step > 0 && step % labels.length === 0);
  }));
}

/** Positions named by "B", "A, C" or "B) Астана"; null when a letter is unknown, repeated or out of order. */
function answerPositions(answer: string, labels: string[], texts: string[]): number[] | null {
  const latin = fold(labels[1]) === "B";
  const position = (letter: string) => {
    const at = labels.findIndex(label => fold(label) === fold(letter));
    // In a list А Б В Г a Latin "B" may mean the look-alike "В" or the second option.
    return latin || at === 0 || labels[at]?.toUpperCase() === letter.toUpperCase() ? at : -1;
  };
  const [, named, text] = /^(\p{L})\s*[).]\s*(.+)$/u.exec(tidy(answer)) ?? [];
  if (named && texts[position(named)] === text) return [position(named)];
  const found = answer.replace(/[).]$/, "").split(/\s*[,;]\s*|\s+(?:и|және|and)\s+/iu).map(position);
  return found.every((at, i) => at > (found[i - 1] ?? -1)) ? found : null;
}

function readBlock({ text, options, answer, broken }: Block): PastedQuestion | PasteProblem {
  const labels = options.map(option => option.label), folded = labels.map(fold).join("");
  const texts = options.map(option => tidy(option.text));
  const wording = text.join("\n");
  if (options.length < 2) return "few_options";
  if (broken) return broken;
  if (options.length > MAX_OPTIONS) return "over_limit";
  if ([wording, ...texts].some(part => ANSWER_INSIDE.test(part))) return "answer_unclear";
  if (!ALPHABETS.some(alphabet => alphabet.startsWith(folded)) ||
    options.some((option, i) => option.dot !== options[0].dot || holdsLabel(option, i, folded))) return "layout";
  if ((options.some(option => option.mark === "+") && options.some(option => option.mark === "*")) || texts.some(option => MISPLACED_MARK.test(option))) return "answer_unclear";
  const marked = options.flatMap((option, i) => option.mark ? [i] : []);
  const correct = answer === null ? marked : answerPositions(answer, labels, texts);
  if (!correct || (marked.length && marked.join() !== correct.join())) return "answer_unclear";
  if (!correct.length) return texts.some(option => option.startsWith("+")) ? "answer_unclear" : "correct_answers_missing";
  const answers = correct.map(i => texts[i]);
  const question: PastedQuestion = {
    question: wording, options: texts,
    ...(answers.length > 1 ? { type: "multiple_select", correct_answer: "", correct_answers: answers } : { type: "multiple_choice", correct_answer: answers[0] }),
  };
  return questionProblem({ ...question, id: "pasted" }) ?? question;
}

/** Reads pasted text; at most `room` questions are taken, the rest are reported and counted in `extra`. */
export function parsePastedQuestions(source: string, room: number): PasteResult {
  const result: PasteResult = { questions: [], skipped: [], extra: 0 };
  splitBlocks(source).forEach((block, i) => {
    const read = readBlock(block);
    if (typeof read !== "string" && result.questions.length < room) result.questions.push(read);
    else {
      if (typeof read !== "string") result.extra += 1;
      result.skipped.push({ block: i + 1, text: block.raw.join("\n"), problem: typeof read === "string" ? read : "over_limit" });
    }
  });
  return result;
}

/** The same question as the editor stores it; the teacher adds the explanation and skill there. */
export const editorQuestion = (question: PastedQuestion, id: string): Question => ({ id, explanation: "", skill_tag: "", ...question });

/** The only variant of a test made from the teacher's own questions; null when none could be read. */
export function ownVariant(title: string, text: string): TestVariant | null {
  const questions = parsePastedQuestions(text, MAX_QUESTIONS).questions.map((question, i) => editorQuestion(question, `manual-${i + 1}`));
  return questions.length ? { title, instructions: "", questions } : null;
}
