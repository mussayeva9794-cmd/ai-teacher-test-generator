import Link from "next/link";
import { Brand } from "./brand";
import { LanguageSwitcher } from "./language-switcher";
import { getT } from "@/lib/i18n/server";

export default async function NotFound() {
  const { t } = await getT();
  return <div className="wrap">
    <header className="topbar"><Brand /><LanguageSwitcher /></header>
    <main className="panel" style={{ maxWidth: 640, margin: "8vh auto" }}>
      <div className="eyebrow">404</div>
      <h1 style={{ fontSize: "clamp(1.9rem, 5vw, 2.8rem)", margin: "12px 0" }}>{t.notFound.title}</h1>
      <p className="muted">{t.notFound.text}</p>
      <Link className="btn primary" href="/">{t.common.home}</Link>
    </main>
  </div>;
}
