// Answering the mistakes once more in the student's answer review. It works only on what the page already has:
// nothing here is graded, saved or sent.
import type { ReviewItem } from "./assessment";
import type { Question } from "./types";
import { answerText } from "./answer-format";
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
 * A typed answer without its formatting: spaces, kinds of dashes, the decimal sign, case and a final full stop.
 * A space stays where it can carry meaning: between two words and inside numbers ("2 1/3" is not "21/3"), except in
 * thousands such as "10 000".
 */
const plain = (text: string) => normalized(text).replace(/[‐‑‒–—−]/g, "-").replace(/(\d),(?=\d)/g, "$1.")
  .replace(/\d+(?: \d+)+/g, (run, at: number, all: string) =>
    /^\d{1,3}(?: \d{3})+$/.test(run) && all[at - 1] !== "." && !/^ ?\//.test(all.slice(at + run.length)) ? run.replaceAll(" ", "") : run)
  .replace(/ /g, (space, at: number, all: string) => /^(?:[\d.,] [\d.,]|\p{L} \p{L})$/u.test(all.slice(at - 1, at + 2)) ? space : "")
  .replace(/\.$/, "");

/**
 * The question to answer again, or null when only the student can compare the answers. Right after submitting the page
 * still has the question itself (`known`). A review opened later holds only texts, so the type is read from them, and
 * only where they leave no doubt; a short key is typed in as text.
 */
export function retryQuestion(item: ReviewItem, known?: RetryQuestion): RetryQuestion | null {
  const { correct, given } = item;
  if (!correct || item.dictation) return null;
  if (known?.question === item.question) {
    if (known.type === "dictation" || known.type === "essay") return null;
    // The key is one line of text: with "; " inside an option it could be read in two ways.
    if (known.type === "multiple_select" && known.options?.some(option => option.includes("; "))) return null;
    const choice = known.type === "multiple_choice" || known.type === "true_false";
    return choice && !known.options?.some(option => normalized(option) === normalized(correct)) ? null : known;
  }
  const base = { id: item.id, question: item.question, skill_tag: "" };
  const options = Object.values(TRUE_FALSE_OPTIONS).map(pair => [...pair] as string[]).find(pair => pair.includes(correct) && (!given || pair.includes(given)));
  if (options) return { ...base, type: "true_false", options };
  const pairs = correct.split("; ").map(pair => pair.split(" → "));
  const lefts = new Set(pairs.map(([left]) => left));
  const rights = [...new Set(pairs.map(([, right]) => right))];
  const rows = given.split("; ");
  if (pairs.length > 1 && lefts.size === pairs.length && pairs.every(pair => pair.length === 2) &&
    rows.length === pairs.length && pairs.every(([left], i) => [...rights, "—"].some(right => rows[i] === `${left} → ${right}`))) {
    return { ...base, type: "matching", pairs: pairs.map(([left]) => ({ left, right: "" })), match_options: rights.sort((a, b) => a.localeCompare(b)) };
  }
  // The student's own order is where the new try starts.
  const order = given.split(" → ");
  if (order.length > 1 && sameParts(order, correct.split(" → "))) return { ...base, type: "ordering", items: order };
  // Sentences, lists, chains and formulas are too easy to type differently.
  return correct.length <= 30 && correct.trim().split(/\s+/).length <= 3 && !/; | → |[$\\^*()]/.test(correct) ? { ...base, type: "short_answer" } : null;
}

/** Whether to remind of the unit: a guessed question (not `known`) is typed as text, and its key is a number with words or a sign after it. */
export const asksForUnit = (question: RetryQuestion | null | undefined, known: RetryQuestion | undefined, correct: string) =>
  question?.type === "short_answer" && question !== known && /^[-−–]?\d[\d\s]*(?:[.,]\d+)?\s*[\p{L}%‰°€₸]\D*$/u.test(correct.trim());

/** Compares a new answer with the revealed one. */
export function checkRetry(question: RetryQuestion, correct: string, value: unknown): RetryVerdict {
  const full = { ...question, correct_answer: "", explanation: "" };
  const answer = question.type === "ordering" ? value ?? question.items : value;
  const text = answerText(full, answer);
  const rows = answer as Record<string, string> | undefined;
  if (!text.trim() || question.type === "matching" && question.pairs?.some(pair => !rows?.[pair.left])) return "empty";
  if (question.type === "problem") {
    const key = question.unit && correct.endsWith(` ${question.unit}`) ? correct.slice(0, -question.unit.length - 1) : correct;
    return checkProblemAnswer({ ...full, correct_answer: key }, answer) ? "right" : "wrong";
  }
  if (question.type === "short_answer") return plain(text) === plain(correct) ? "right" : "differs";
  const right = question.type === "multiple_select" ? sameParts(text.split("; "), correct.split("; ")) : normalized(text) === normalized(correct);
  return right ? "right" : "wrong";
}

/** Solved counts only before the answer was opened, and stays solved afterwards. */
export const nextMark = (mark: RetryMark | undefined, event: RetryMark): RetryMark => mark === "solved" || mark === "shown" ? mark : event;
