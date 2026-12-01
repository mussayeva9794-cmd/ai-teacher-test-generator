// Models write physics problems the way textbooks do: Greek letters (ε, φ), subscripts (q₁),
// superscripts (r²) and constants named but not declared (k, g, ε₀). The evaluator and the
// variable rules want plain ASCII, so those habits are repaired here before validation.

const GREEK: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "eps", ζ: "zeta", η: "eta", θ: "theta", λ: "lam", μ: "mu",
  ρ: "rho", σ: "sigma", τ: "tau", φ: "phi", ψ: "psi", ω: "omega", Δ: "Delta", Φ: "Phi", Ω: "Omega",
};
const SUBSCRIPTS = "₀₁₂₃₄₅₆₇₈₉";

// Used only when a formula names one of them without declaring it as a variable.
const CONSTANTS: Record<string, string> = {
  g: "9.8", k: "9e9", c: "3e8", eps0: "8.85e-12", e0: "8.85e-12", epsilon0: "8.85e-12", mu0: "1.2566e-6",
};

const IDENTIFIER = /(?<![\p{L}\p{N}_.])[\p{L}_][\p{L}\p{N}_₀-₉]*/gu;

/** A variable name in plain Latin letters, digits and underscores. */
export function asciiName(name: string): string {
  return name.replace(/[₀-₉]/g, (digit) => String(SUBSCRIPTS.indexOf(digit)))
    .replace(/[Α-ω]/g, (letter) => GREEK[letter] ?? "")
    .replace(/[^A-Za-z0-9_]/g, "");
}

type Fields = {
  variables: { name: string; min: number; max: number; step: number }[];
  formula: string;
  question: string;
  explanation: string;
};

export function cleanProblemFields(fields: Fields): Fields {
  const rename = (name: string) => asciiName(name) || name;
  const variables = fields.variables.map((variable) => ({ ...variable, name: rename(variable.name) }));
  const declared = new Set(variables.map((variable) => variable.name));
  // "E = k*q/r^2" is a formula with its name in front; "a=...;b=..." answers several things and is left to fail.
  const assigned = /^\s*[\p{L}_][\p{L}\p{N}_₀-₉]*\s*=(?!=)([^=;]*)$/u.exec(fields.formula);
  const formula = (assigned ? assigned[1] : fields.formula).replace(/[−–—]/g, "-").replace(/[×·⋅]/g, "*").replace(/²/g, "^2").replace(/³/g, "^3").replace(/√/g, "sqrt")
    .replace(IDENTIFIER, (name) => {
      const plain = rename(name);
      return !declared.has(plain) && Object.hasOwn(CONSTANTS, plain) ? `(${CONSTANTS[plain]})` : plain;
    });
  // {ε} in the text must follow the renamed variable.
  const places = (text: string) => text.replace(/\{([^{}]+)\}/g, (whole, inner: string) => /^[\p{L}_][\p{L}\p{N}_₀-₉]*$/u.test(inner.trim()) ? `{${rename(inner.trim())}}` : whole);
  return { variables, formula, question: places(fields.question), explanation: places(fields.explanation) };
}
