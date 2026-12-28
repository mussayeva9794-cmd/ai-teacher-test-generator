import type { Question } from "./types";
import { questionProblem, type QuestionProblem } from "./question-validation";

// Turns questions pasted from Word into questions for the editor. Whatever cannot be
// read for certain is returned with the reason and its text, never guessed or dropped.
type PasteProblem = QuestionProblem | "few_options" | "layout" | "plus_unclear" | "answer_unclear" | "no_answer" | "over_limit";
type PastedQuestion = Pick<Question, "type" | "question" | "options" | "correct_answer" | "correct_answers">;
export type PasteResult = { questions: PastedQuestion[]; skipped: { block: number; text: string; problem: PasteProblem }[] };
type Option = { label: string; dot: string; marked: boolean; text: string };
type Block = { raw: string[]; text: string[]; number: number; dot: string; lastItem: number; options: Option[]; answer: string | null; stray: boolean; joined: boolean };

const MAX_OPTIONS = 6; // as many as the editor lets a teacher add
const NUMBER = /^(?:вопрос|сұрақ|question|№)?\s*(\d{1,3})\s*(\)|\.(?!\d))\s*(.*)$/iu;
const OPTION = /^(\*+|\+)?\s*([A-HА-ЗСНӘҒ])\s*([).])\s*(.*)$/iu;
const ANSWER = /^(?:правильн\S+\s+|верн\S+\s+|дұрыс\s+|correct\s+)?(?:ответы?|жауа[пб]\p{L}*|answers?)\s*[:–—-]\s*(.*)$/iu;
// A star that stands alone is the option itself: the multiplication sign.
const STARS = /^\*+\s*(?=[^\s*])|(?<=[^\s*])\s*\*+$/g;
// "+Астана" is a mark, while "+5", "+x" and "+sin x" may be the option itself.
const PLUS_WORD = /^\+\s*(?!(?:sin|cos|tg|ctg|tan|log|lg|ln)(?!\p{L}))(?=\p{L}{2})/iu;

// Folded letters: a Cyrillic "В" and a Latin "B" look the same, so they are the same label.
const fold = (letter: string) => "ABCDEH"["АВСДЕН".indexOf(letter.toUpperCase())] ?? letter.toUpperCase();
const LATIN = "ABCDEFGH";
const ALPHABETS = [LATIN, ...["АБВГДЕЖЗ", "АӘБВГҒДЕ"].map(letters => [...letters].map(fold).join(""))];

function splitBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let gap = true;
  const start = (raw: string, text: string, number = 0, dot = "", joined = false) => {
    blocks.push({ raw: [raw], text: text ? [text] : [], number, dot, lastItem: 0, options: [], answer: null, stray: false, joined });
  };
  // A line that broke into the options of the question above makes that question unreliable.
  const giveBack = () => {
    const { raw } = blocks.pop()!, above = blocks.at(-1)!;
    above.raw.push(...raw);
    above.stray = true;
  };
  const closeBlock = () => { if (blocks.at(-1)?.joined && !blocks.at(-1)!.options.length) giveBack(); };

  for (const raw of source.split(/\r\n|[\r\n\v\u2028]/)) {
    const line = raw.replace(/[\u200B\u00AD]/g, "").replace(/\s+/g, " ").trim(), block = blocks.at(-1);
    if (!line) { gap = true; block?.raw.push(""); continue; }
    const [answer, option, number] = [ANSWER, OPTION, NUMBER].map(pattern => pattern.exec(line));
    // "1) ... 2) ..." under question "1." is a list inside its wording, not new questions.
    const item = number && block?.number && !block.options.length && block.answer === null &&
      (number[2] !== block.dot || +number[1] <= block.number || +number[1] === block.lastItem + 1);
    if (answer && block) {
      block.raw.push(raw);
      if (block.answer !== null) block.stray = true;
      block.answer = answer[1];
    } else if (option) {
      const above = blocks.at(-2);
      if (block && !block.number && !block.options.length && above?.options.length && above.answer === null && fold(option[2]) !== "A") giveBack();
      if (block) blocks.at(-1)!.raw.push(raw); else start(raw, "");
      blocks.at(-1)!.options.push({ label: option[2].toUpperCase(), dot: option[3], marked: Boolean(option[1]), text: option[4] });
    } else if (number && !item) {
      closeBlock();
      start(raw, number[3], +number[1], number[2]);
    } else if (!block || block.options.length || block.answer !== null || (gap && !block.number)) {
      closeBlock();
      start(raw, line, 0, "", Boolean(block?.options.length && block.answer === null && !gap));
    } else {
      block.raw.push(raw);
      block.text.push(line);
      if (item) block.lastItem = +number[1];
    }
    gap = false;
  }
  closeBlock();
  return blocks;
}

/** "A) 3   B) 4" on one line: the text of an option holds the label of the next one. */
const holdsNextLabel = ({ text, dot }: Option, index: number) => [...text.matchAll(/\s[*+]?(\p{L})([).])/gu)].some(match => {
  const before = text.slice(0, match.index);
  return match[2] === dot && ALPHABETS.some(alphabet => alphabet[index + 1] === fold(match[1])) && before.split("(").length <= before.split(")").length;
});

/** Positions named by an answer line such as "B", "A, C" or "B) Астана"; null when unclear. */
function answerPositions(answer: string, options: Option[], latin: boolean): number[] | null {
  const position = (letter: string) => {
    const exact = options.findIndex(option => option.label === letter.toUpperCase());
    // In a list А Б В Г a Latin "B" may mean the look-alike "В" or the second option.
    if (exact >= 0 || (!latin && /[B-Z]/i.test(letter))) return exact;
    return options.findIndex(option => fold(option.label) === fold(letter));
  };
  const full = /^(\p{L})\s*[).]\s*(.+)$/u.exec(answer);
  const letters = full && options[position(full[1])]?.text === full[2] ? [full[1]]
    : answer.split(/[\s,;.()]+/).filter(part => part && !/^(и|және|and)$/iu.test(part)).flatMap(part => part === part.toUpperCase() ? [...part] : [part]);
  const found = [...new Set(letters.map(position))].sort((a, b) => a - b);
  return found.length && found[0] >= 0 ? found : null;
}

function readBlock(block: Block): PastedQuestion | PasteProblem {
  const labels = block.options.map(option => fold(option.label)).join("");
  if (block.options.length < 2 && !block.stray) return "few_options";
  if (block.options.length > MAX_OPTIONS) return "over_limit";
  if (block.stray || !ALPHABETS.some(alphabet => alphabet.startsWith(labels)) || block.options.some(holdsNextLabel)) return "layout";
  const signed = block.options.some(option => /^\*?\s*[-−–]/.test(option.text));
  const options = block.options.map(option => {
    const bare = option.text.replace(STARS, "");
    const text = option.marked || signed || bare !== option.text ? bare : bare.replace(PLUS_WORD, "");
    return { ...option, text, marked: option.marked || text !== option.text };
  });
  let correct = options.flatMap((option, i) => option.marked ? [i] : []);
  if (block.answer !== null) {
    const named = answerPositions(block.answer, options, LATIN.startsWith(labels));
    if (!named || (correct.length && correct.join() !== named.join())) return "answer_unclear";
    correct = named;
  }
  if (!correct.length) return options.some(option => option.text.startsWith("+")) ? "plus_unclear" : "no_answer";
  const answers = correct.map(i => options[i].text);
  const question: PastedQuestion = {
    question: block.text.join("\n"), options: options.map(option => option.text),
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
