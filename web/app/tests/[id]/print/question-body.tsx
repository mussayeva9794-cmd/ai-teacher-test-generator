import type { Dictionary } from "@/lib/i18n/dictionaries";
import { mathParts } from "@/lib/math-parts";
import { choiceLabel, matchChoices, scrambledItems } from "@/lib/print-sheet";
import type { Question } from "@/lib/types";
import { MathText } from "../../../math-text";

/** Two columns, or one when a formula that cannot break into lines may not fit in half a page. */
const columns = (name: string, texts: string[] = []) =>
  texts.some(text => mathParts(text).some((part, i) => i % 2 && part.replace(/\\[A-Za-z]+/g, "x").replace(/[{}^_\s]/g, "").length > 24)) ? `${name} print-wide` : name;

type Props = { question: Question; pr: Dictionary["print"]; reusable?: boolean; choices?: string[] };

/** What a question asks on paper, without its answer. With an answer sheet (`reusable`) there is no place to write here. */
export function QuestionBody({ question, pr, reusable = false, choices = matchChoices(question) }: Props) {
  return <>
    <p className="print-question"><MathText text={question.question} /></p>
    {question.type === "multiple_choice" && <ul className={columns("print-options", question.options)}>{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={option} /></li>)}</ul>}
    {question.type === "multiple_select" && <><p className="print-hint">{reusable ? pr.selectAllSheetHint : pr.selectAllHint}</p><ul className={columns("print-options", question.options)}>{question.options?.map((option, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={option} /></li>)}</ul></>}
    {question.type === "ordering" && <><p className="print-hint">{reusable ? pr.orderSheetHint : pr.orderHint}</p><ul className="print-order">{scrambledItems(question).map((item, i) => <li key={i}>{reusable ? <b>{choiceLabel(pr.letters, i)})</b> : <i />} <MathText text={item} /></li>)}</ul></>}
    {question.type === "true_false" && <>{!reusable && <p className="print-hint">{pr.trueFalseHint}</p>}<p className="print-tf">{question.options?.map((option, i) => <span key={i}>{option}</span>)}</p></>}
    {question.type === "matching" && <><p className="print-hint">{reusable ? pr.matchSheetHint : pr.matchHint}</p><div className={columns("print-match", question.pairs?.flatMap(pair => [pair.left, pair.right]))}><ol>{question.pairs?.map((pair, i) => <li key={i}><b>{i + 1}.</b> <span><MathText text={pair.left} /></span> {!reusable && <i />}</li>)}</ol><ul>{choices.map((choice, i) => <li key={i}><b>{choiceLabel(pr.letters, i)})</b> <MathText text={choice} /></li>)}</ul></div></>}
    {question.type === "dictation" && question.dictation_mode === "copy" && <p className="print-copy">{question.correct_answer}</p>}
  </>;
}
