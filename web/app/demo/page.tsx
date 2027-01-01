import type { Metadata } from "next";
import Link from "next/link";
import { Brand, BRAND_NAME } from "../brand";
import { LanguageSwitcher } from "../language-switcher";
import { TextSize } from "../text-size";
import { getT } from "@/lib/i18n/server";
import { DemoTest } from "./demo-test";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t.meta.demoTitle, description: t.meta.demoDescription };
}

export default async function DemoPage() {
  const { t } = await getT();
  return <div className="student-shell">
    <header className="topbar"><Brand /><LanguageSwitcher /><TextSize /><Link className="btn ghost" href="/login">{t.common.signIn}</Link></header>
    <DemoTest />
    <footer className="footer"><span>{BRAND_NAME}</span><Link href="/privacy">{t.common.privacy}</Link></footer>
  </div>;
}
