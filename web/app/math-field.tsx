"use client";

import { useEffect, useRef } from "react";

type MathFieldElement = HTMLElement & { value: string; setOptions?: (options: Record<string, unknown>) => void };

/** A field for typing a formula (fractions, powers, roots); it reports LaTeX. */
export function MathField({ value, onChange, label, disabled }: { value: string; onChange: (latex: string) => void; label: string; disabled?: boolean }) {
  const ref = useRef<MathFieldElement | null>(null);
  const change = useRef(onChange);
  change.current = onChange;

  useEffect(() => {
    let cancelled = false;
    // The editor is large, so it loads only when a student reaches such a question.
    void import("mathlive").then(() => {
      const field = ref.current;
      if (cancelled || !field) return;
      field.value = value;
      field.setOptions?.({ mathVirtualKeyboardPolicy: "auto", smartFence: true });
      field.addEventListener("input", () => change.current(field.value));
      // Nothing can be pasted: strict tests block it everywhere.
      field.addEventListener("paste", event => event.preventDefault());
    });
    return () => { cancelled = true; };
    // The field keeps its own text; it is only filled once, when it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A saved answer that arrives after the field appeared (restore) is shown once.
  useEffect(() => {
    const field = ref.current;
    if (field && "value" in field && field.value !== value && document.activeElement !== field) field.value = value;
  }, [value]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Tag = "math-field" as any;
  return <Tag ref={ref} aria-label={label} className="math-field" {...(disabled ? { disabled: "" } : {})} />;
}
