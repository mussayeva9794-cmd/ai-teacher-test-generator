import { questionVersions } from "./board-review";
import { correctLabel, mixedChoices } from "./print-sheet";
import { byStudent, markedRows, type SlipWork } from "./result-slips";
import type { Question, TestRow } from "./types";

// Paper sheets to redo the questions a student got wrong. Mistakes are the same as on the result slips.
// correct: the right answer with this student's own numbers, for the teacher's key only.
export type SheetQuestion = { number: number; question: Question; correct: string };
export type MistakeSheet = ReturnType<typeof mistakeSheet>;

function mistakeSheet(work: SlipWork, variants: TestRow["variants"]) {
  const questions = variants[work.variant_name]?.questions ?? [];
  const today = questionVersions(questions);
  const { rows, missed, unscored } = markedRows(work, questions);
  const tasks: SheetQuestion[] = [];
  // Numbers of the questions whose wording may differ from what the student got; null for a removed one.
  const left: (number | null)[] = [];
  for (const { stored: { id }, number, text, changed, unsure, correct } of missed) {
    const question = questions.find((item) => item.id === id);
    // An old link keeps no fingerprints, and then even the numbers of a problem are filled into today's text.
    const same = question && !changed && !unsure && work.versions?.[id] === today[id];
    if (same && number !== null && text) tasks.push({ number, question: { ...question, question: text }, correct });
    else left.push(number);
  }
  return {
    id: work.id, name: work.student_name, email: null as string | null, variant: work.variant_name, submitted: work.submitted_at,
    tasks, left,
    unscored: unscored.length > 0,
    clean: work.percentage !== null && rows.length > 0 && !missed.length && !unscored.length,
  };
}

/** One sheet for each submitted work, as with the result slips; a sheet without tasks is not printed. */
export const mistakeSheets = (works: SlipWork[], variants: TestRow["variants"]): MistakeSheet[] => byStudent(works, (work) => mistakeSheet(work, variants));

export const sheetName = ({ name, email }: Pick<MistakeSheet, "name" | "email">) => email ? `${name} (${email})` : name;

/** Works with full marks, without those of a student who gets a sheet for another work: byStudent() gives the email to works that share a name. */
export function needNoSheet(sheets: MistakeSheet[]) {
  const printed = new Set(sheets.flatMap(({ tasks, email }) => tasks.length && email ? [email] : []));
  return sheets.filter(({ clean, email }) => clean && !(email && printed.has(email)));
}

/** The questions left out, by variant, each once: removed ones come last. */
export function leftOut(sheets: MistakeSheet[]) {
  return [...new Set(sheets.map((sheet) => sheet.variant))].sort().map((variant) => ({
    variant,
    numbers: [...new Set(sheets.flatMap((sheet) => sheet.variant === variant ? sheet.left : []))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity)),
  })).filter(({ numbers }) => numbers.length);
}

/** The teacher's key: each printed question once for its variant. A problem may have several answers, each with the students it belongs to. */
export function sheetKey(sheets: MistakeSheet[], letters: string) {
  return [...new Set(sheets.filter((sheet) => sheet.tasks.length).map((sheet) => sheet.variant))].sort().map((variant) => {
    const rows = new Map<number, Map<string, string[]>>();
    for (const sheet of sheets) if (sheet.variant === variant) for (const { number, question, correct } of sheet.tasks) {
      const answer = question.type === "problem" ? correct : correctLabel(question, letters, mixedChoices(question));
      if (!answer) continue; // An essay without the teacher's notes.
      const answers = rows.get(number) ?? new Map<string, string[]>();
      rows.set(number, answers.set(answer, [...answers.get(answer) ?? [], sheetName(sheet)]));
    }
    return { variant, rows: [...rows].sort(([a], [b]) => a - b).map(([number, answers]) => ({ number, answers: [...answers].map(([answer, names]) => ({ answer, names })) })) };
  });
}
