import assert from "node:assert/strict";
import test from "node:test";
import { hasMath, mathParts, mathPlain } from "../lib/math-parts.ts";

const formulas = text => mathParts(text).filter((_, i) => i % 2);

test("formulas are found, prices and blanks are not", () => {
  const plain = ["$5 and $10", "от $5 до $10", "5 $", "$5", "5$ or 10$", "5 $ и 10 $", "5 $ and 10 $", "$5-$10", "5$, 10$", "$___$", "$___$ и $_ $", "$$", "$x\ny$", "",
    "$5 және $10", "цена $5, скидка $2", "$5–$10", "$1,000 and $2,500", "$5k and $10k", "$5 ___ $6", "5$-10$", "$ 5 и $ 10",
    "P = $5, Q = $10", "$10 × 3 = $30", "$50 - 10% = $45", "$5 → $10", "$5k × 3 = $15k", "5$ < 10$", "5$ (было 10$)"];
  for (const [text, expected] of [
    ["$x^2$", ["x^2"]],
    ["Найдите $x$, если $2x+3=7$.", ["x", "2x+3=7"]],
    ["$v = s / t$", ["v = s / t"]],
    ["$5$ см", ["5"]],
    ["2$x$ и 3$\\sqrt{2}$", ["x", "\\sqrt{2}"]],
    ["равно 5 $x$ 2 раза", ["x"]],
    ["$ x + 1 $", [" x + 1 "]],
    ["$x = 2 или x = 3$", ["x = 2 или x = 3"]],
    ["It costs $5 and $x^2$ more", ["x^2"]],
    ["$x_1$ и $x_{12}$", ["x_1", "x_{12}"]],
    ["цена 5$, а $x$ равен", ["x"]],
    // A formula right after a number.
    ...["(x+1)=4", "(x+1) - 3", "(a+b) + 1", "<x<10", "-x+1", ":x = 4", ";y=2", " см ", " AB ", "(3+1)", "(3+1)=8", "(3+1) - 2"].map(latex => [`y = 2$${latex}$`, [latex]]),
    ["$2x + 1 = $5", ["2x + 1 = "]], ["$2 x = $10", ["2 x = "]],
    ["$x$2", ["x"]], ["$x$5 рет", ["x"]], ["$2 x $5 рет", ["2 x "]], ["2$ sin 30 $", [" sin 30 "]], ["$5$ и $10$", ["5", "10"]],
    // Alone in the text: everything that is not clearly a price stays a formula.
    ...["<", ">", "=", "+", "-", "∅", "?", "...", "2 x + 3 = 7", "3 a + 5 b", "2 a = 10", "2 n + 1", "5 м = 500 см", "1 км = 1000 м",
      "x ", " x", " ABC ", " sin x ", " x = 5 см ", "2 ч 30 мин", "2 или 3"].map(latex => [`$${latex}$`, [latex]]),
    ...plain.map(text => [text, []]),
  ]) {
    assert.deepEqual(formulas(text), expected, text);
    assert.equal(hasMath(text), expected.length > 0, text);
    // Nothing is lost.
    assert.equal(mathParts(text).map((part, i) => i % 2 ? `$${part}$` : part).join(""), text);
  }
});

test("a formula as plain text means the same formula", () => {
  for (const [latex, expected] of [
    ["x^2", "x²"], ["x^{10}", "x¹⁰"], ["10^{-3}", "10⁻³"], ["x^{a+b}", "x^(a+b)"], ["x^ab", "x^a b"], ["2^x", "2^x"],
    ["\\frac{1}{2}", "1/2"], ["\\frac12", "1/2"], ["1\\frac{1}{2}", "1 1/2"], ["\\frac{a+b}{2c}", "(a+b)/(2c)"], ["\\frac{1}{2}x", "(1/2)x"],
    ["\\frac{1}{2} x", "(1/2)x"], ["\\frac{1}{2}^2", "(1/2)²"], ["1/\\frac{a}{b}", "1/(a/b)"], ["\\left(\\frac{x}{y}\\right)^2", "(x/y)²"], ["\\frac{1}{2} + x", "1/2 + x"],
    ["\\sqrt{2}", "√2"], ["\\sqrt2x", "(√2)x"], ["2\\sqrt{x+1}", "2 √(x+1)"], ["\\sqrt[3]{8}", "³√8"],
    ["-x^2", "-x²"], ["x^{-1}", "x⁻¹"], ["\\sqrt{a}b", "(√a)b"], ["\\sqrt{x^2}", "√(x²)"], ["\\sqrt{x}^2", "(√x)²"], ["\\frac{1}{\\frac{2}{3}}", "1/(2/3)"],
    ["a\\cdot-b", "a·-b"], ["x^2\\sqrt[3]{8}", "x² ³√8"], ["\\sin\\frac{x}{2}", "sin (x/2)"], ["\\sin x\\cos y", "sin x cos y"],
    ["\\text{tg}\\frac{x}{2}", "tg (x/2)"], ["\\operatorname{ctg}^2\\frac{x}{2}", "ctg² (x/2)"], ["\\operatorname{arctg}\\frac{1}{2}", "arctg (1/2)"], ["\\text{tg}x", "tg x"],
    ["\\log_a\\frac{1}{2}", "log_a (1/2)"], ["\\sin x+\\frac{1}{2}", "sin x+1/2"], ["\\sin x\\cdot\\frac{1}{2}", "sin x·1/2"], ["\\frac{1}{2}!", "(1/2)!"], ["{x}^2", "x²"],
    ["90^\\circ", "90°"], ["2\\pi r", "2π r"], ["\\sin^2 x", "sin² x"], ["x \\le 3{,}5", "x ≤ 3,5"], ["x_1", "x₁"], ["H_2O", "H₂O"], ["5\\,\\text{м/с}", "5 м/с"],
  ]) assert.equal(mathPlain(`$${latex}$`), expected, latex);
  assert.equal(mathPlain("при $x^2$ за $5"), "при x² за $5");
  assert.equal(mathPlain("Астана"), "Астана");
  // Unclear or too complex: nothing rather than another formula.
  for (const latex of ["{a+b}^2", "2{\\frac{1}{2}}", "{\\frac{1}{2}}^2", "x^2{}^3", "a_n^2", "2^x!", "\\frac{}{2}", "\\sin x\\frac{1}{2}", "\\sin 2\\frac{x}{3}", "\\log_{ab}x\\frac{1}{2}", "\\int_0^1 x", "\\begin{cases}x\\\\y\\end{cases}", "\\frac{1}", "x^", "x}^2", "\\left.x\\right|", "\\sqrt[k]{x}"]) assert.equal(mathPlain(`$${latex}$`), null, latex);
});
