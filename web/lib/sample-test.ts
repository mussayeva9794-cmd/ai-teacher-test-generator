import { demoVariant } from "./demo-test";
import { testLanguage, type Locale } from "./i18n/config";
import { TRUE_FALSE_OPTIONS } from "./true-false";
import type { FileTest } from "./test-file";
import type { Question } from "./types";

// The ready test a teacher can add to an empty library: the questions of the public /demo sample and two more.
// `topics` go with the questions in their order.

type SampleText = {
  title: string; topic: string; grade: string; instructions: string; topics: string[];
  sun: { question: string; explanation: string };
  biology: { question: string; correct_answer: string; explanation: string };
};

const TEXTS: Record<Locale, SampleText> = {
  ru: {
    title: "Пример теста: проверь себя", topic: "Разные предметы", grade: "7 класс",
    instructions: "Внимательно прочитайте каждый вопрос. В одном из них несколько правильных ответов.",
    topics: ["География Казахстана", "Животные", "Солнечная система", "Живая природа", "Единицы измерения", "Уравнения"],
    sun: { question: "Солнце — это планета.", explanation: "Солнце — звезда. Вокруг него движутся планеты, в том числе Земля." },
    biology: { question: "Как называется наука о живых организмах? Ответьте одним словом.", correct_answer: "Биология", explanation: "Биология изучает живые организмы: растения, животных, грибы, бактерии." },
  },
  kk: {
    title: "Тест үлгісі: өзіңді тексер", topic: "Әртүрлі пәндер", grade: "7-сынып",
    instructions: "Әр сұрақты мұқият оқыңыз. Бір сұрақта бірнеше дұрыс жауап бар.",
    topics: ["Қазақстан географиясы", "Жануарлар", "Күн жүйесі", "Тірі табиғат", "Өлшем бірліктері", "Теңдеулер"],
    sun: { question: "Күн — планета.", explanation: "Күн — жұлдыз. Планеталар, соның ішінде Жер де, оны айнала қозғалады." },
    biology: { question: "Тірі ағзалар туралы ғылым қалай аталады? Бір сөзбен жауап беріңіз.", correct_answer: "Биология", explanation: "Биология тірі ағзаларды зерттейді: өсімдіктерді, жануарларды, саңырауқұлақтарды, бактерияларды." },
  },
  en: {
    title: "Sample test: check yourself", topic: "Mixed subjects", grade: "Grade 7",
    instructions: "Read each question carefully. One of them has more than one correct answer.",
    topics: ["Geography of Kazakhstan", "Animals", "The Solar System", "Living nature", "Units of measurement", "Equations"],
    sun: { question: "The Sun is a planet.", explanation: "The Sun is a star. The planets, including the Earth, move around it." },
    biology: { question: "What is the science of living things called? Answer in one word.", correct_answer: "Biology", explanation: "Biology studies living things: plants, animals, fungi and bacteria." },
  },
};

export function sampleTest(locale: Locale): FileTest {
  const { title, topic, grade, instructions, topics, sun, biology } = TEXTS[locale];
  const language = testLanguage(locale);
  const [peak, units, equation, mammals] = demoVariant(locale).questions;
  const options = [...TRUE_FALSE_OPTIONS[language]];
  const questions: Question[] = [
    peak, mammals,
    { ...sun, id: "sun", type: "true_false", options, correct_answer: options[1], skill_tag: "" },
    { ...biology, id: "biology", type: "short_answer", skill_tag: "" },
    units, equation,
  ];
  return {
    title, topic, language, grade_level: grade,
    variants: { "Variant A": { title, instructions, questions: questions.map((question, index) => ({ ...question, skill_tag: topics[index] })) } },
  };
}

/** The sample as the text of a test file, the body /api/tests/import takes. Written here, as lib/test-file.ts is too much code for the library page. */
export const sampleFile = (locale: Locale) => JSON.stringify({ format: "mugalim-test", version: 1, test: sampleTest(locale) });
