// Questions that make no sense alone: they send the student to a text, a picture or another question that is not on the screen.
// Only the wording tells, so a doubtful question counts as such. Every repetition is bounded, so long questions stay quick.

/** Whole words in any case, one alternative a line. */
const wording = (...lines: string[]) => new RegExp(`(?<!\\p{L})(?:${lines.join("|")})`, "iu");
const END = String.raw`(?!\p{L})`, WORD = String.raw`(?:\p{L}{1,25}\s+)?`;

const RU_LOOK = String.raw`(?:на|по|из|в|с|согласно|с\s+помощью|при\s+помощи|использу(?:я|йте|й)|пользуясь|(?:рассмотр|изуч|посмотр)(?:ите|и|ев|ив)(?:\s+на)?|(?:про)?анализируйте|опишите|(?:данн|эт|приведенн|представленн|следующ)\p{L}{1,3})\s+`;
const KK_THIS = String.raw`(?:осы|мына|берілген|келтірілген|төмендегі|жоғарыдағы)\s+`;
const KK_USE = String.raw`\p{L}{0,3}\s+(?:бойынша|арқылы|қара|пайдалан|сүйен|сипатта)`;
// The multiplication table, the periodic table and a spreadsheet are known without a picture.
const KK_TABLE = String.raw`(?<!(?:көбейту|менделеев\p{L}{0,4}|периодтық|электрондық)\s+)кесте`;
const KK_PICTURE = `(?:(?:фото)?сурет|сызба(?:нұсқа)?|диаграмма|график|карта|${KK_TABLE})`;
const EN_LOOK = String.raw`(?:according\s+to|based\s+on|in|on|from|at|read|see|study|examine|describe|us(?:e|ing)|does|do)\s+(?:the|this|these|that)\s+(?:(?!periodic|multiplication|times)\p{L}{1,25}\s+)?`;
const EN_PICTURE = String.raw`(?:picture|image|photo(?:graph)?|figure|diagram|chart|graph|map|drawing|illustration|table)s?(?!\p{L})`;

const PICTURE = wording(
  `рисун(?:ок|к(?:а|е|у|ом|и|ов|ам|ах))${END}|картинк(?:а|е|у|и|ой|ам|ах)${END}|изображен(?:о|а|ы)?\\s+(?:ниже|выше)|прослушайте`,
  `(?:закрашенн|заштрихованн)\\p{L}{2,3}${END}|(?:закрашена|заштрихована)\\s*\\?|(?:боялған|штрихталған)\\s+(?:фигура|бөлі|аймақ|аудан|сектор)|shaded\\s+(?:region|area|part|figure|shape|section)`,
  `${RU_LOOK}${WORD}(?:картин(?:а|е|у|ы|ой|ах)|схем(?:а|е|у|ы|ой|ах|ам)|диаграмм(?:а|е|у|ы|ой|ах|ам)|чертеж(?:е|у|а|ом|ах|ам)?|карт(?:а|е|у|ы|ой|ах|ам)|фото(?:графи(?:я|и|ю|ей|ях|ям))?|изображени(?:е|и|ю|я|ем|ях))${END}`,
  // A graph given by its formula needs no picture, unless the formula is only y = f(x).
  `${RU_LOOK}${WORD}график(?:а|е|у|ом|и|ов|ах|ам)?${END}(?!\\s+функции\\s+\\$?[yу]\\s*=\\s*(?!\\s|f))`,
  `${RU_LOOK}(?:(?!электронн|периодическ)\\p{L}{1,25}\\s+)?таблиц(?:а|е|у|ы|ей|ах|ам)${END}(?!\\s+(?:умножения|сложения|менделеева|квадратов|истинности|excel))`,
  `(?:схема|диаграмма|график|карта|таблица|чертеж|фотография)\\s+(?:ниже|выше)`,
  `(?:фото)?сурет(?:ті|те|тегі|тен|тің|терде|тердегі|терді|інде|індегі)${END}`,
  `(?:сызба(?:нұсқа)?|диаграмма)(?:да|дағы|дан|ны|ның)${END}|карта(?:сын)?(?:да|дағы|дан|ан|ны)${END}|график(?:те|тегі|тен|ті)${END}|графигі(?:нен${END}|\\s+(?:бойынша|арқылы))`,
  `${KK_TABLE}(?:де|дегі|ден|ні)${END}|${KK_PICTURE}${KK_USE}|${KK_THIS}${KK_PICTURE}`,
  `${EN_LOOK}${EN_PICTURE}(?!\\s+(?:function|method|of\\s+(?:the\\s+)?(?:function\\s+)?\\$?y\\s*=))|${EN_PICTURE}\\s+(?:\\p{L}{1,25}\\s+)?(?:below|above)${END}|(?:this|these)\\s+${EN_PICTURE}`,
);

// Typing and formatting a text is a topic of its own, with no text to read.
const TYPING = String.raw`(?<!(?:редактор|формат|цвет|размер|набор|ввод|обработк|создани|выделени|копировани|удалени|шрифт)\p{L}{0,8}\s+)`;
const TEXT = wording(
  `${TYPING}текст(?:а|е|у|ом|ах|ам|ов)${END}|отрыв(?:ок|к(?:а|е|у|ом|и|ов|ах))${END}|фрагмент(?:а|е|у|ом|ы|ов)?${END}|абзац(?:а|е|у|ем|ах|ев)${END}`,
  `(?:данн|эт|приведенн|представленн|следующ)\\p{L}{1,3}\\s+${WORD}текст${END}|текст\\s+(?:ниже|выше)|озаглавь|(?:данн|эт|приведенн|представленн)\\p{L}{1,3}\\s+стро(?:к|ф)`,
  `(?:прочита(?:йте|й|в)|прочти(?:те)?|перечитайте)\\s+${WORD}(?:текст|стихотворени|рассказ|басн|стать|сказк|диалог|произведени|строк|строф)`,
  // "The hero of the story?" without naming the story.
  `(?:стихотворени(?:я|и)|рассказ(?:а|е)|басн(?:и|е)|сказк(?:и|е)|произведени(?:я|и))\\s*(?:[?.!,;:]|$)`,
  `мәтін(?:нің|де|дегі|нен|ге)${END}|мәтінді${END}(?!\\s+(?:формат|өңде|енгіз|теру))|мәтін\\s+(?:бойынша|мазмұны|авторы)|үзінді\\p{L}{0,4}${END}|${KK_THIS}мәтін`,
  `(?:өлең|әңгіме|шығарма|ертегі)(?:ді|ні|ны)\\s+(?:оқ|тыңда)|(?<=^\\s*)(?:өлең|әңгіме|шығарма|ертегі)(?:нің|ның)${END}`,
  `(?:the|this)\\s+${WORD}(?:text|passage|extract|excerpt|paragraph)${END}(?!\\s+(?:editor|box|file|format|of\\s+time))|(?:text|passage)\\s+(?:below|above)${END}`,
  `read\\s+(?:the|this)\\s+(?:poem|story|dialogue|article)|(?:the|this)\\s+(?:poem|story)\\s*(?:[?.!,;:]|$)`,
);
// Another question is meant only when it is named as such: "Решите задачу: 2x = 6", "из 20 вопросов" and "the previous term" are complete.
const OTHER_QUESTION = wording(
  `предыдущ\\p{L}{2,3}\\s+(?:вопрос|задани|задач|пример|упражнени|пункт|ответ|решени|результат)`,
  `(?:из|в|к|с|по|ответ\\p{L}{0,2}\\s+на|ответ\\p{L}{0,2}|решени\\p{L}|результат\\p{L}{0,2})\\s+(?:(?:вопрос|задани|задач|пример|упражнени)\\p{L}{0,3}\\s+(?:№\\s*)?\\d|\\d{1,2}-\\p{L}{1,3}\\s+(?:вопрос|задани|задач|пример|упражнени))`,
  `алдыңғы\\s+(?:сұра[қғ]|тапсырма|есеп|мысал|жауа[пб]|нәтиже)|\\d{1,2}\\s?[-–]\\s?(?:[іы]?н?ш[іы]\\s+)?(?:сұра[қғ]|тапсырма|есеп|мысал)`,
  `previous\\s+(?:question|task|problem|exercise|example|answer|result|part)|(?:in|from|of|to|use|using|see)\\s+(?:question|task|problem|exercise)\\s+\\d`,
);
/** A question this long probably holds its text itself; it can never hold a picture. */
const OWN_TEXT = 250;

export function missesMaterial(question: string): boolean {
  const text = question.replace(/ё/g, "е").replace(/Ё/g, "Е");
  return PICTURE.test(text) || (text.length < OWN_TEXT && TEXT.test(text)) || OTHER_QUESTION.test(text);
}
