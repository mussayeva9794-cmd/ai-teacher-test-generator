import assert from "node:assert/strict";
import test from "node:test";
import { hasMath, mathParts, mathPlain } from "../lib/math-parts.ts";

const formulas = text => mathParts(text).filter((_, i) => i % 2);

test("formulas are found, prices and blanks are not", () => {
  const plain = ["$5 and $10", "от $5 до $10", "5 $", "$5", "5$ or 10$", "5 $ и 10 $", "5 $ and 10 $", "$5-$10", "$5 or 10$", "5$, 10$", "$___$ и $_ $", "$$", "$x\ny$", ""];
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
    ["90^\\circ", "90°"], ["2\\pi r", "2π r"], ["\\sin^2 x", "sin² x"], ["x \\le 3{,}5", "x ≤ 3,5"], ["x_1", "x₁"], ["H_2O", "H₂O"], ["5\\,\\text{м/с}", "5 м/с"],
  ]) assert.equal(mathPlain(`$${latex}$`), expected, latex);
  assert.equal(mathPlain("при $x^2$ за $5"), "при x² за $5");
  assert.equal(mathPlain("Астана"), "Астана");
  for (const latex of ["\\int_0^1 x", "\\begin{cases}x\\\\y\\end{cases}", "\\frac{1}", "x^", "x}^2", "\\left.x\\right|", "\\sqrt[k]{x}"]) assert.equal(mathPlain(`$${latex}$`), null, latex);
});
