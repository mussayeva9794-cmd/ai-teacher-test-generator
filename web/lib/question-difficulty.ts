import type { TestRow } from "./types";

export type Difficulty = "easy" | "medium" | "hard";

// Variants A–C are written at fixed difficulties. The mixed variant D takes
// question N from easy, medium and hard in turn (see generateVariants), and a
// replacement keeps the difficulty in its id prefix.
const VARIANT_DIFFICULTY: Record<string, Difficulty> = { "Variant A": "easy", "Variant B": "medium", "Variant C": "hard" };
const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

/** Whether B, C and D were made from A (see make-variants): the ids of their questions end in -vb, -vc and -vd. One left is enough, the rest may be replaced. */
export const madeByShuffling = (variants: TestRow["variants"]) => ["Variant B", "Variant C", "Variant D"].some(name =>
  variants[name]?.questions?.some(({ id }) => /-v[bcd]$/.test(id)));

const prefixOf = (questionId: string) => DIFFICULTIES.find((difficulty) => questionId.split("-")[0] === difficulty);
// The only variant of a test, as in a work on mistakes, has no difficulty of its own: the ids tell it.
// Nor have the variants made from it by shuffling.
const oneLevel = (variants: TestRow["variants"]) => Object.keys(variants).length === 1 || madeByShuffling(variants);

export function questionDifficulty(variants: TestRow["variants"], variantName: string, questionId: string): Difficulty {
  if (!oneLevel(variants) && Object.hasOwn(VARIANT_DIFFICULTY, variantName)) return VARIANT_DIFFICULTY[variantName];
  const mixed = /^mixed-(\d+)$/.exec(questionId);
  if (mixed) return DIFFICULTIES[(Number(mixed[1]) - 1) % 3];
  return prefixOf(questionId) ?? "medium";
}

/** How the id of a teacher's copy begins, so that the copy keeps the difficulty where only the id tells it. */
export const copyPrefix = (variants: TestRow["variants"], questionId: string) => (oneLevel(variants) && prefixOf(questionId)) || "manual";
