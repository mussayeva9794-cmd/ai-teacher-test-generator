"use client";

import katex from "katex";
import "katex/dist/katex.min.css";

// Text where $...$ marks a formula. Everything else stays plain text.
const PARTS = /(\$[^$\n]+\$)/g;

export function MathText({ text }: { text: string }) {
  if (!text.includes("$")) return <>{text}</>;
  return <>{text.split(PARTS).map((part, i) => {
    if (part.length < 3 || !part.startsWith("$") || !part.endsWith("$")) return part;
    // KaTeX escapes what it does not know; trust stays off so a link or macro cannot run.
    const html = katex.renderToString(part.slice(1, -1), { throwOnError: false, trust: false, strict: "ignore" });
    return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
  })}</>;
}
