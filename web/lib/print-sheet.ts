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

/** Rows for deleted tasks are left out; the screen warns that the table needs a look. */
export const rubricRows = (variant: TestVariant) => variant.assessment!.rows.filter(row => row.task <= variant.questions.length);
