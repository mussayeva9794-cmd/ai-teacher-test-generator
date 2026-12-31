// Answering the mistakes once more in the student's answer review. It works only on what the page already has:
// nothing here is graded, saved or sent.
import type { ReviewItem } from "./assessment";
import type { Question } from "./types";
import { answerText } from "./answer-format";
import { tryEvaluate } from "./math-expr";
import { checkProblemAnswer } from "./problem";
import { normalized } from "./scoring";
import { TRUE_FALSE_OPTIONS } from "./true-false";

export type RetryQuestion = Omit<Question, "correct_answer" | "explanation" | "formula" | "variables"> & { match_options?: string[] };
/** "differs": not the same text as the key, which does not prove the answer wrong. */
export type RetryVerdict = "empty" | "right" | "wrong" | "differs";
export type RetryMark = "tried" | "shown" | "solved";

const sorted = (parts: string[]) => parts.map(normalized).sort();
const sameParts = (a: string[], b: string[]) => a.length === b.length && sorted(a).every((part, i) => part === sorted(b)[i]);

/**
 * The question to answer again, or null when only the student can compare the answers. Right after submitting the page
 * still has the question itself (`known`). A review opened later holds only texts, so the type is read from them, and
 * only where they leave no doubt; a short answer is typed in.
 */
export function retryQuestion(item: ReviewItem, known?: RetryQuestion): RetryQuestion | null {
  const { correct, given } = item;
  if (!correct || item.dictation) return null;
  if (known?.question === item.question) {
    if (known.type === "dictation" || known.type === "essay") return null;
    const choice = known.type === "multiple_choice" || known.type === "true_false";
    return choice && !known.options?.some(option => normalized(option) === normalized(correct)) ? null : known;
  }
  const base = { id: item.id, question: item.question, skill_tag: "" };
  const options = Object.values(TRUE_FALSE_OPTIONS).map(pair => [...pair] as string[]).find(pair => pair.includes(correct) && (!given || pair.includes(given)));
  if (options) return { ...base, type: "true_false", options };
  const pairs = correct.split("; ").map(pair => pair.split(" → "));
  const lefts = new Set(pairs.map(([left]) => left));
  const rows = given.split("; ");
  if (pairs.length > 1 && lefts.size === pairs.length && pairs.every(pair => pair.length === 2) &&
    (!given || rows.length === pairs.length && pairs.every(([left], i) => rows[i].startsWith(`${left} → `)))) {
    return { ...base, type: "matching", pairs: pairs.map(([left]) => ({ left, right: "" })), match_options: [...new Set(pairs.map(([, right]) => right))].sort((a, b) => a.localeCompare(b)) };
  }
  // The student's own order is where the new try starts.
  const order = given.split(" → ");
  if (order.length > 1 && sameParts(order, correct.split(" → "))) return { ...base, type: "ordering", items: order };
  const [, number, unit] = /^(-?\d+(?:[.,]\d+)?)(?: (\S.{0,29}))?$/.exec(correct) ?? [];
  // The tolerance is unknown here: exact, except for a long fraction nobody types in full.
  if (number && (given ? tryEvaluate(given) !== null : !unit)) return { ...base, type: "problem", unit, tolerance: /[.,]\d{4}/.test(number) ? 1 : 0 };
  // Lists, chains and formulas are too easy to type differently.
  return correct.length <= 40 && !/; | → |[$\\^*()]/.test(correct) ? { ...base, type: "short_answer" } : null;
}

/** Compares a new answer with the revealed one; `exact` when the page has the question itself, not a guess from its texts. */
export function checkRetry(question: RetryQuestion, correct: string, value: unknown, exact: boolean): RetryVerdict {
  const full = { ...question, correct_answer: "", explanation: "" };
  const answer = question.type === "ordering" ? value ?? question.items : value;
  const text = answerText(full, answer);
  const rows = answer as Record<string, string> | undefined;
  if (!text.trim() || question.type === "matching" && question.pairs?.some(pair => !rows?.[pair.left])) return "empty";
  if (question.type === "problem") {
    const key = question.unit && correct.endsWith(` ${question.unit}`) ? correct.slice(0, -question.unit.length - 1) : correct;
    const correct_answer = question.answer_kind === "expression" ? key : key.replace(",", ".");
    return checkProblemAnswer({ ...full, correct_answer }, answer) ? "right" : exact ? "wrong" : "differs";
  }
  const right = question.type === "multiple_select" ? sameParts(text.split("; "), correct.split("; ")) : normalized(text) === normalized(correct);
  return right ? "right" : question.type === "short_answer" ? "differs" : "wrong";
}

/** Solved counts only before the answer was opened, and stays solved afterwards. */
export const nextMark = (mark: RetryMark | undefined, event: RetryMark): RetryMark => mark === "solved" || mark === "shown" ? mark : event;
