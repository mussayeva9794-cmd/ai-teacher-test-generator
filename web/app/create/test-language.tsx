"use client";

import { useState } from "react";
import { testLanguage } from "@/lib/i18n/config";
import { useI18n } from "../i18n-provider";

/** The language of a new test: that of the interface (the server renders the same one) until the teacher chooses another. */
export function useTestLanguage() {
  const { locale } = useI18n();
  const [chosen, setChosen] = useState("");
  return [chosen || testLanguage(locale), setChosen, chosen] as const;
}

export function TestLanguage({ value, onChange }: { value: string; onChange: (language: string) => void }) {
  return <label className="field">{useI18n().t.create.language}<select value={value} onChange={e => onChange(e.target.value)}><option value="russian">Русский</option><option value="kazakh">Қазақша</option><option value="english">English</option></select></label>;
}
