import type { Question } from "./types";
import { questionProblem, type QuestionProblem } from "./question-validation";

// Turns questions pasted from Word into questions for the editor. The format is strict on
// purpose: whatever may be read in two ways is returned with the reason and its text.

type PasteProblem = QuestionProblem | "few_options" | "layout" | "extra_line" | "mark_unclear" | "answer_unclear" | "no_answer" | "over_limit";
type PastedQuestion = Pick<Question, "type" | "question" | "options" | "correct_answer" | "correct_answers">;
export type PasteResult = { questions: PastedQuestion[]; skipped: { block: number; text: string; problem: PasteProblem }[] };
type Option = { mark: string; label: string; dot: string; text: string };
type Block = { raw: string[]; text: string[]; number: number; dot: string; options: Option[]; answer: string | null; broken: boolean };

const MAX_OPTIONS = 6; // as many as the editor lets a teacher add
const NUMBER = /^(?:вопрос|сұрақ|question|№)?\s*(\d{1,3})\s*(\)|\.(?!\d))\s*(.*)$/iu;
const OPTION = /^(\*+|\+)?\s*([A-HА-ЗСНӘҒ])\s*([).])\s*(.*)$/iu;
const ANSWER = /^(?:(?:правильный|верный|дұрыс|correct)\s+)?(?:ответ|жауап|жауабы|answer)\s*[:–—-]\s*(.*)$/iu;
// "Ответ: B", "Ответы: 1-A" or "Ответ B" anywhere in a line.
const ANSWER_INSIDE = /(?:ответ|жауа[пб]|answer|ключ|кілт)\p{L}*\s*(?:[:=–—-]\s*\S|[№(]*[\p{L}\d][).]*$)|:\s+\p{L}[).]?$/iu;
// "*text", "text*" and "+text" look like marks in a place where marks are not read.
const MISPLACED_MARK = /^\*.|.\*$|^\+\s*\p{L}{2}/u;

const tidy = (text: string) => text.replace(/\s+/g, " ");
// A Cyrillic "В" and a Latin "B" look the same, so they are the same label.
const fold = (letter: string) => "ABCEH"["АВСЕН".indexOf(letter.toUpperCase())] ?? letter.toUpperCase();
const ALPHABETS = ["ABCDEFGH", "АВСДЕFGH", "АБВГДЕЖЗ", "АӘБВГҒДЕ"].map(letters => [...letters].map(fold).join(""));

function splitBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let gap = false;
  for (const raw of source.split(/\r\n|[\r\n\v\u2028]/)) {
    const line = raw.replace(/[\u200B\u00AD]/g, "").trim();
    const block = blocks.at(-1);
    if (!line) { gap = true; block?.raw.push(""); continue; }
    const [number, option, answer] = [NUMBER, OPTION, ANSWER].map(pattern => pattern.exec(line));
    const hasOptions = Boolean(block?.options.length);
    const nextNumber = number && (!block || gap || (!hasOptions && block.number) || (number[2] === block.dot && +number[1] === block.number + 1));
    // After a blank line these still belong to the options above, and make them unclear.
    const tail = option || ANSWER_INSIDE.test(line) || (hasOptions && /^\p{Ll}/u.test(line));

    if (!block || nextNumber || (gap && !tail)) {
      const [, digits = "0", dot = "", text = line] = nextNumber ? number : [];
      // What follows a numbered question without options may be a part of it.
      const broken = Boolean(block?.number && !hasOptions);
      blocks.push({ raw: [raw], text: text ? [tidy(text)] : [], number: +digits, dot, options: [], answer: null, broken });
    } else {
      block.raw.push(raw);
      if (option && block.answer === null && !(gap && (hasOptions || !block.number))) {
        block.options.push({ mark: option[1]?.[0] ?? "", label: option[2], dot: option[3], text: option[4] });
      } else if (answer && hasOptions && block.answer === null && !gap) block.answer = answer[1];
      else if (!hasOptions && !option && !number) block.text.push(tidy(line));
      else block.broken = true;
    }
    gap = false;
  }
  return blocks;
}

/** Two columns of options in one line: "A) 3   C) 5". Names such as "А. С. Пушкин" are kept after "A)". */
function holdsLabel({ text, dot, label }: Option) {
  const upper = (letter: string) => letter === letter.toUpperCase();
  const outside = text.replace(/\([^()]*\)/g, "");
  const dotted = dot === "." ? /(?<!\p{L})([A-HА-ЗСНӘҒ])\.(?=\s*\S)/giu : /(?<=[^\s.]\s+)([A-HА-ЗСНӘҒ])\.(?=\s+(?:\d|\p{L}{2}))/giu;
  return /\t|\s{3}/.test(text) || /(?<!\p{L})[A-HА-ЗСНӘҒ]\s?\)/iu.test(outside) ||
    [...outside.matchAll(dotted)].some(match => upper(match[1]) === upper(label));
}

/** Positions named by "B" or "A, C"; null when a letter is unknown, repeated or out of order. */
function answerPositions(answer: string, labels: string[]): number[] | null {
  const latin = fold(labels[1]) === "B";
  const found = answer.replace(/[).]$/, "").split(/\s*[,;]\s*|\s+(?:и|және|and)\s+/iu).map(letter => {
    const at = labels.findIndex(label => fold(label) === fold(letter));
    // In a list А Б В Г a Latin "B" may mean the look-alike "В" or the second option.
    return latin || at === 0 || labels[at]?.toUpperCase() === letter.toUpperCase() ? at : -1;
  });
  return found.every((at, i) => at > (found[i - 1] ?? -1)) ? found : null;
}

function readBlock({ text, options, answer, broken }: Block): PastedQuestion | PasteProblem {
  const labels = options.map(option => option.label);
  const texts = options.map(option => tidy(option.text));
  const wording = text.join("\n");
  if (options.length < 2) return "few_options";
  if (options.length > MAX_OPTIONS) return "over_limit";
  if (broken) return "extra_line";
  if ([wording, ...texts].some(part => ANSWER_INSIDE.test(part))) return "answer_unclear";
  if (!ALPHABETS.some(alphabet => alphabet.startsWith(labels.map(fold).join(""))) ||
    options.some(option => option.dot !== options[0].dot || holdsLabel(option))) return "layout";

  const marks = new Set(options.map(option => option.mark).filter(Boolean));
  if (marks.size > 1 || texts.some(option => MISPLACED_MARK.test(option))) return "mark_unclear";
  const marked = options.flatMap((option, i) => option.mark ? [i] : []);
  const correct = answer === null ? marked : answerPositions(answer, labels);
  if (!correct || (marked.length && marked.join() !== correct.join())) return "answer_unclear";
  if (!correct.length) return texts.some(option => option.startsWith("+")) ? "mark_unclear" : "no_answer";

  const answers = correct.map(i => texts[i]);
  const question: PastedQuestion = {
    question: wording, options: texts,
    ...(answers.length > 1 ? { type: "multiple_select", correct_answer: "", correct_answers: answers } : { type: "multiple_choice", correct_answer: answers[0] }),
  };
  return questionProblem({ ...question, id: "pasted" }) ?? question;
}

/** Reads pasted text; at most `room` questions are taken, the rest are reported. */
export function parsePastedQuestions(source: string, room: number): PasteResult {
  const result: PasteResult = { questions: [], skipped: [] };
  splitBlocks(source).forEach((block, i) => {
    const read = readBlock(block);
    if (typeof read !== "string" && result.questions.length < room) result.questions.push(read);
    else result.skipped.push({ block: i + 1, text: block.raw.join("\n").trimEnd(), problem: typeof read === "string" ? read : "over_limit" });
  });
  return result;
}
