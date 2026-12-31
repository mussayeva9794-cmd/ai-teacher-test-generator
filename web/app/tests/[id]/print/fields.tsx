import type { Dictionary } from "@/lib/i18n/dictionaries";

export function Fields({ pr }: { pr: Dictionary["print"] }) {
  return <div className="print-fields"><span>{pr.name}: <i /></span><span>{pr.className}: <i /></span><span>{pr.date}: <i /></span></div>;
}
