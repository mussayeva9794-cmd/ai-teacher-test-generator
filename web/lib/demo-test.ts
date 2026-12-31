import type { Locale } from "./i18n/config";
import type { Question, TestVariant } from "./types";

// The sample test on /demo. Every language lists its options and pairs in the
// same order: the right answers are positions, and answers already given are
// carried over by position when the visitor switches the language.

type DemoText = {
  peak: { question: string; options: string[]; explanation: string };
  units: { question: string; pairs: [string, string][]; explanation: string };
  equation: { question: string; explanation: string };
  mammals: { question: string; options: string[]; explanation: string };
};

const TEXTS: Record<Locale, DemoText> = {
  ru: {
    peak: {
      question: "Какая вершина самая высокая в Казахстане?",
      options: ["Белуха", "Хан-Тенгри", "Талгар", "Аксоран"],
      explanation: "Хан-Тенгри находится в горах Тянь-Шань. Его высота — около 7000 метров.",
    },
    units: {
      question: "Соотнесите физическую величину и её единицу измерения.",
      pairs: [["Сила", "ньютон"], ["Давление", "паскаль"], ["Энергия", "джоуль"]],
      explanation: "Силу измеряют в ньютонах, давление — в паскалях, энергию — в джоулях.",
    },
    equation: {
      question: "Решите уравнение $\\frac{2x + 1}{3} = 5$. Чему равен $x$?",
      explanation: "Умножим обе части на 3: $2x + 1 = 15$. Тогда $2x = 14$ и $x = 7$.",
    },
    mammals: {
      question: "Какие из этих животных — млекопитающие?",
      options: ["Беркут", "Каспийский тюлень", "Осётр", "Летучая мышь"],
      explanation: "Тюлень и летучая мышь кормят детёнышей молоком. Беркут — птица, осётр — рыба.",
    },
  },
  kk: {
    peak: {
      question: "Қазақстандағы ең биік шың қайсы?",
      options: ["Мұзтау", "Хан Тәңірі", "Талғар", "Ақсораң"],
      explanation: "Хан Тәңірі шыңы Тянь-Шань тауларында орналасқан. Оның биіктігі — шамамен 7000 метр.",
    },
    units: {
      question: "Физикалық шаманы оның өлшем бірлігімен сәйкестендіріңіз.",
      pairs: [["Күш", "ньютон"], ["Қысым", "паскаль"], ["Энергия", "джоуль"]],
      explanation: "Күш ньютонмен, қысым паскальмен, энергия джоульмен өлшенеді.",
    },
    equation: {
      question: "Теңдеуді шешіп, $x$ мәнін табыңыз: $\\frac{2x + 1}{3} = 5$.",
      explanation: "Теңдеудің екі жағын 3-ке көбейтеміз: $2x + 1 = 15$. Сонда $2x = 14$, $x = 7$.",
    },
    mammals: {
      question: "Қай жануарлар сүтқоректілерге жатады?",
      options: ["Бүркіт", "Каспий итбалығы", "Бекіре", "Жарқанат"],
      explanation: "Итбалық пен жарқанат төлін сүтпен қоректендіреді. Бүркіт — құс, бекіре — балық.",
    },
  },
  en: {
    peak: {
      question: "Which is the highest peak in Kazakhstan?",
      options: ["Belukha", "Khan Tengri", "Talgar", "Aksoran"],
      explanation: "Khan Tengri is in the Tian Shan mountains. It is about 7,000 metres high.",
    },
    units: {
      question: "Match each physical quantity with its unit.",
      pairs: [["Force", "newton"], ["Pressure", "pascal"], ["Energy", "joule"]],
      explanation: "Force is measured in newtons, pressure in pascals and energy in joules.",
    },
    equation: {
      question: "Solve the equation $\\frac{2x + 1}{3} = 5$. What is $x$?",
      explanation: "Multiply both sides by 3: $2x + 1 = 15$. Then $2x = 14$ and $x = 7$.",
    },
    mammals: {
      question: "Which of these animals are mammals?",
      options: ["Golden eagle", "Caspian seal", "Sturgeon", "Bat"],
      explanation: "Seals and bats feed their young with milk. The golden eagle is a bird, the sturgeon is a fish.",
    },
  },
};

export function demoVariant(locale: Locale): TestVariant {
  const { peak, units, equation, mammals } = TEXTS[locale];
  const base = { correct_answer: "", skill_tag: "" };
  const questions: Question[] = [
    { ...base, ...peak, id: "peak", type: "multiple_choice", correct_answer: peak.options[1] },
    { ...base, ...units, id: "units", type: "matching", pairs: units.pairs.map(([left, right]) => ({ left, right })) },
    { ...base, ...equation, id: "equation", type: "problem", formula: "7", correct_answer: "7", tolerance: 0 },
    { ...base, ...mammals, id: "mammals", type: "multiple_select", correct_answers: [mammals.options[1], mammals.options[3]] },
  ];
  return { title: "", instructions: "", questions };
}

/** Whether anything was chosen or typed; a cleared choice leaves empty text behind. */
export function isAnswered(answer: unknown): boolean {
  return Object.values(answer ?? "").some((part) => String(part).trim() !== "");
}

const choices = (question: Question) => [...(question.options ?? []), ...(question.pairs ?? []).flatMap(({ left, right }) => [left, right])];

/** The same answers in the words of another language; typed numbers stay as they are. */
export function translateAnswers(answers: Record<string, unknown>, from: Locale, to: Locale): Record<string, unknown> {
  if (from === to) return answers;
  const target = demoVariant(to).questions;
  return Object.fromEntries(demoVariant(from).questions.filter(({ id }) => id in answers).map((question) => {
    const before = choices(question);
    const after = choices(target.find(({ id }) => id === question.id)!);
    const word = (value: unknown) => after[before.indexOf(String(value))] ?? value;
    const answer = answers[question.id];
    if (Array.isArray(answer)) return [question.id, answer.map(word)];
    if (answer && typeof answer === "object") return [question.id, Object.fromEntries(Object.entries(answer).map(([left, right]) => [word(left), word(right)]))];
    return [question.id, word(answer)];
  }));
}
