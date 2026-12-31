"use client";

import { memo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { mathParts } from "@/lib/math-parts";

/** Text where $...$ marks a formula. Everything else stays plain text. */
export const MathText = memo(function MathText({ text }: { text: string }) {
  if (!text.includes("$")) return <>{text}</>;
  return <>{mathParts(text).map((part, i) => {
    if (i % 2 === 0) return part;
    // KaTeX escapes what it does not know; trust stays off so a link or macro cannot run.
    const html = katex.renderToString(part, { throwOnError: false, trust: false, strict: "ignore" });
    return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
  })}</>;
});
