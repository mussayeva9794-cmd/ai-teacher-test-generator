import type { Question, QuestionType, TestVariant } from "./types";
import { scrambledOrder } from "./scramble";

// What the paper version shows, shared by the print page and the Word file.

/** Empty lines left for a handwritten answer. */
export const WRITING_LINES: Partial<Record<QuestionType, number>> = { problem: 3, short_answer: 2, dictation: 12, essay: 18 };

/** Letter for choice `i`, falling back to a number past the end of the alphabet given. */
export const choiceLabel = (letters: string, i: number) => letters[i] ?? String(i + 1);

/** Ordering items printed shuffled. Paper shows no question ids, so an id seed is safe here; online uses a secret seed. */
export const scrambledItems = (question: Question) => scrambledOrder(question.items || [], question.id);

/** Right-hand matching items in the same sorted order students see. */
export const matchChoices = (question: Question) => (question.pairs || []).map(pair => pair.right).sort((a, b) => a.localeCompare(b));

/** The same choices for a sheet of its own: when sorting happens to give the right order, they are mixed instead. */
export function mixedChoices(question: Question): string[] {
  const rights = (question.pairs || []).map(pair => pair.right);
  const choices = matchChoices(question);
  return choices.every((choice, i) => choice === rights[i]) ? scrambledOrder(rights, question.id) : choices;
}

/** Rows for deleted tasks are left out; the screen warns that the table needs a look. */
export const rubricRows = (variant: TestVariant) => variant.assessment!.rows.filter(row => row.task <= variant.questions.length);

const comparable = (text: string) => text.trim().toLocaleLowerCase();

/** Places of the right options in the printed order. */
function correctOptions(question: Question): number[] {
  if (!question.options) return [];
  const options = question.options.map(comparable);
  if (question.type !== "multiple_select") return [options.indexOf(comparable(question.correct_answer))].filter(i => i >= 0);
  const correct = new Set((question.correct_answers || []).map(comparable));
  return options.flatMap((option, i) => correct.has(option) ? [i] : []);
}

/** For each left-hand item, the letter of its pair. */
const matchLetters = (question: Question, letters: string, choices = matchChoices(question)) => (question.pairs || []).map(pair => choiceLabel(letters, choices.indexOf(pair.right)));

/** For each printed line, its position in the correct order. */
const orderPositions = (question: Question) => scrambledItems(question).map(item => String((question.items || []).indexOf(item) + 1));

/** The right answer as the teacher's key writes it; `choices` are the right-hand matching items as printed. */
export function correctLabel(question: Question, letters: string, choices?: string[]): string {
  if (question.type === "problem") return question.unit ? `${question.correct_answer} ${question.unit}` : question.correct_answer;
  if (question.type === "matching") return matchLetters(question, letters, choices).map((letter, i) => `${i + 1} — ${letter}`).join(", ");
  if (question.type === "ordering") return orderPositions(question).join(", ");
  return correctOptions(question).map(i => `${choiceLabel(letters, i)}) ${question.options![i]}`).join("; ") || question.correct_answer;
}

/** One question on the answer sheet; `marked`, `values` and `answer` are for the teacher's key only. */
export type AnswerRow =
  | { kind: "choice"; labels: string[]; marked: number[] }
  | { kind: "cells"; labels: string[]; values: string[] }
  | { kind: "line"; lines: number; answer: string; unit?: string }
  | { kind: "separate" };

export function answerRow(question: Question, letters: string): AnswerRow {
  const lettered = (items: unknown[] = []) => items.map((_, i) => choiceLabel(letters, i));
  switch (question.type) {
    case "multiple_choice":
    case "multiple_select": return { kind: "choice", labels: lettered(question.options), marked: correctOptions(question) };
    // Printed without letters, so the sheet repeats the words.
    case "true_false": return { kind: "choice", labels: question.options || [], marked: correctOptions(question) };
    case "matching": return { kind: "cells", labels: (question.pairs || []).map((_, i) => String(i + 1)), values: matchLetters(question, letters) };
    case "ordering": return { kind: "cells", labels: lettered(question.items), values: orderPositions(question) };
    case "problem": return { kind: "line", lines: 1, answer: correctLabel(question, letters), unit: question.unit };
    case "dictation":
    case "essay": return { kind: "separate" };
    // About 25 handwritten letters fit on a line of the sheet.
    default: return { kind: "line", lines: question.correct_answer.length > 25 ? 2 : 1, answer: question.correct_answer };
  }
}

/**
 * Question places split into pages. A page holds two columns of 27 rows (a long answer takes two),
 * so every page can carry its own name line and the key breaks exactly where the student's sheet does.
 */
export function sheetPages(rows: AnswerRow[]): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  rows.forEach((row, i) => {
    const size = row.kind === "line" ? row.lines : row.kind === "separate" ? 1 : Math.ceil(row.labels.length / (row.kind === "choice" ? 8 : 6));
    if (used + size > 54) { pages.push([]); used = 0; }
    pages.at(-1)!.push(i);
    used += size;
  });
  return pages;
}

/** A dictation or an essay alone has nothing to put on an answer sheet. */
export const hasAnswerSheet = (variant: TestVariant) => variant.questions.some(question => question.type !== "dictation" && question.type !== "essay");
