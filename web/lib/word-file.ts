import type { Question, TestVariant } from "./types";
import { INTL_LOCALES, type Locale } from "./i18n/config";
import { dictionaries, type Dictionary } from "./i18n/dictionaries/index";
import { variantLabel } from "./labels";
import { docx, paragraph, table, textRun, writingLines } from "./docx";
import { formulaRun } from "./docx-math";
import { WRITING_LINES, choiceLabel, matchChoices, rubricRows, scrambledItems } from "./print-sheet";

// The Word version of the print page (app/tests/[id]/print): the same texts in the same order.

/** Text with $...$ formulas, as in MathText. Outside the question "$5 or $10" is money, so a formula there must look like LaTeX. */
const rich = (text: string, isQuestion = false) => text.split(/(\$[^$\n]+\$)/g).map((part, i) =>
  i % 2 && (isQuestion || /[\\^]|_(?![_\s$])/.test(part)) ? formulaRun(part.slice(1, -1)) : part && textRun(part)).join("");
const line = (text: string, style?: string) => paragraph(rich(text), style);

function questionBody(question: Question, s: Dictionary): string {
  const pr = s.print;
  const options = (texts: string[] = []) => texts.map((text, i) => line(`${choiceLabel(pr.letters, i)}) ${text}`));
  switch (question.type) {
    case "multiple_choice": return options(question.options).join("");
    case "multiple_select": return line(pr.selectAllHint, "Hint") + options(question.options).join("");
    case "ordering": return line(pr.orderHint, "Hint") + scrambledItems(question).map(item => line(`____ ${item}`)).join("");
    case "true_false": return line(pr.trueFalseHint, "Hint") + line((question.options || []).join(" ".repeat(12)));
    case "matching": return line(pr.matchHint, "Hint") + table([4819, 4819], options(matchChoices(question)).map((right, i) =>
      [line(`${i + 1}. ${question.pairs![i].left} ______`), right]), false) + line("");
  }
  const lines = writingLines(WRITING_LINES[question.type] ?? 0);
  if (question.type === "problem" && question.unit) return lines + line(s.math.unitIs(question.unit));
  if (question.type === "dictation" && question.dictation_mode === "copy") return line(question.correct_answer) + lines;
  if (question.type === "essay" && question.criteria?.length) return line(question.criteria.map(item => `${item.name} (${s.written.points(item.points)})`).join(" · "), "Hint") + lines;
  return lines;
}

function rubric(variant: TestVariant, s: Dictionary): string {
  const p = s.testPage;
  const rows = rubricRows(variant);
  const cells = rows.map(row => {
    const level = variant.questions[row.task - 1]?.bloom_level;
    return [row.criterion, level ? s.labels.bloom[level] : "", String(row.task), row.descriptor, String(row.points)];
  });
  const head = [p.rubricCriterion, p.bloomLevel, p.rubricTask, p.rubricDescriptor, p.rubricPoints];
  return line(p.rubricTitle(s.labels.assessmentKind[variant.assessment!.kind]), "Heading2") +
    table([2400, 2100, 1400, 2838, 900], [head, ...cells].map((row, i) => row.map(text => line(text, i ? "Normal" : "TableHead"))), true) +
    line(p.rubricTotal(rows.reduce((sum, row) => sum + row.points, 0)));
}

/** The chosen variants, each on a new page, then the answer sheet. Without `answers` nothing of the key is written. */
export function wordFile(title: string, sheets: { name: string; variant: TestVariant; answers: string[] | null }[], locale: Locale): Blob {
  const s = dictionaries[locale];
  const pr = s.print;
  const pages = sheets.map(({ name, variant }, i) => [
    paragraph(textRun(variantLabel(name, s)), "Normal", i ? "<w:pageBreakBefore/>" : ""),
    line(title, "Heading1"),
    ...[pr.name, pr.className, pr.date].map(field => line(`${field}: ${"_".repeat(36)}`)),
    variant.instructions && line(variant.instructions, "Instructions"),
    ...variant.questions.map((question, n) => paragraph(textRun(`${n + 1}. `) + rich(question.question, true), "Question") + questionBody(question, s)),
  ].join(""));
  const keys = sheets.map(({ name, variant, answers }) => answers &&
    line(pr.keyFor(variantLabel(name, s)), "Heading2") +
    answers.map((answer, n) => line(`${n + 1}. ${answer}`)).join("") +
    (variant.assessment ? rubric(variant, s) : "")).filter(Boolean);
  if (keys.length) pages.push(paragraph(rich(`${pr.keyTitle}: ${title}`), "Heading1", "<w:pageBreakBefore/>"), ...keys as string[]);
  return docx(pages.join(""), INTL_LOCALES[locale]);
}

/** The test title without characters that file names cannot hold; a file with answers says so after it. */
export function wordFileName(title: string, keyTitle = ""): string {
  const clean = (text: string) => text.replace(/[\p{C}\s<>:"/\\|?*]+/gu, " ").replace(/^[. ]+/, "");
  const name = [...clean(title)].slice(0, 100).join("").replace(/[. ]+$/, "") || "test";
  return `${name}${keyTitle && ` (${clean(keyTitle)})`}.docx`;
}
