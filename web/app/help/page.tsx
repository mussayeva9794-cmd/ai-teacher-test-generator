import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { TeacherHeader } from "../teacher-nav";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { getT } from "@/lib/i18n/server";

type Entry = {
  text: string;
  page: "tests" | "create" | "classes";
  /** What to open on that page before the button is in sight. */
  inside?: string;
  tab?: string;
  /** The buttons to press, one after another, under the names they have there. */
  press: string[];
  /** The address the button itself leads to. */
  href?: string;
  when?: string;
};

const PAGES = { tests: "/dashboard", create: "/create", classes: "/classes" };

function guide(t: Dictionary): [keyof Dictionary["help"]["sections"], Entry[]][] {
  const { items, when, openTest, classCard } = t.help;
  const p = t.testPage, c = t.classes;
  const test = { page: "tests", inside: openTest } as const;
  const card = { page: "classes", inside: classCard } as const;
  return [
    ["prepare", [
      { text: items.ai, page: "create", press: [t.create.generate] },
      { text: items.own, page: "create", press: [t.own.openFromCreate], href: "/create/own" },
      { text: items.written, page: "create", press: [t.written.openFromCreate], href: "/create/written", when: when.written },
      { text: items.check, ...test, tab: p.tabReview, press: [t.check.open], when: when.check },
      { text: items.fourVariants, ...test, tab: p.tabReview, press: [p.fourVariants], when: when.oneVariant },
    ]],
    ["give", [
      { text: items.roster, page: "classes", press: [c.create], when: when.roster(p.tabShare) },
      { text: items.message, ...test, tab: p.tabShare, press: [t.shareMessage.open], when: when.link },
      { text: items.qr, ...test, tab: p.tabShare, press: [p.showQr], when: when.link },
      { text: items.revision, ...test, tab: p.tabShare, press: [p.revealAnswers] },
    ]],
    ["lesson", [
      { text: items.board, ...test, tab: p.tabReview, press: [p.boardRun], when: when.notWritten },
      { text: items.teams, ...test, tab: p.tabReview, press: [p.boardRun, p.teamsPlay], when: when.notWritten },
      { text: items.picker, ...card, press: [c.picker.open], when: when.twoStudents },
      { text: items.warmUp, ...card, press: [c.topics.title, c.topics.warmUp.open], when: when.weakTopics },
    ]],
    ["after", [
      { text: items.running, page: "tests", press: [p.tabResults], when: when.running },
      { text: items.analytics, ...test, tab: p.tabResults, press: [p.analyticsShow], when: when.works },
      { text: items.mistakesTest, ...test, tab: p.tabResults, press: [p.analyticsShow, p.mistakesCreate], when: when.mistakes },
      { text: items.marks, ...test, tab: p.tabResults, press: [t.markList.title], when: when.works },
      { text: items.remind, ...test, tab: p.tabResults, press: [t.reminder.open], when: when.remind },
      { text: items.paper, ...test, tab: p.tabResults, press: [t.paper.title], when: when.notWritten },
    ]],
    ["print", [
      { text: items.answerSheet, ...test, press: [p.printTest, t.print.answerSheet], when: when.noSheet },
      { text: items.cards, ...test, press: [p.printTest, t.cards.open] },
      { text: items.mistakeSheets, ...test, tab: p.tabResults, press: [t.mistakeSheets.title], when: when.works },
    ]],
    ["year", [
      { text: items.topics, ...card, press: [c.topics.title], when: when.weakTopics },
      { text: items.parentSheets, ...card, press: [c.progress, c.parentSheets.title], when: when.classWorks },
    ]],
  ];
}

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t.help.title, description: t.help.lead };
}

/** What the site can do, by the moment of a teacher's work. Static text, open without signing in. */
export default async function HelpPage() {
  const { t } = await getT();
  const h = t.help;
  const sections = guide(t);
  return <div className="wrap"><TeacherHeader />
    <main>
      <section className="page-head"><div className="eyebrow">{t.dashboard.eyebrow}</div><h1>{h.title}</h1><p className="muted">{h.lead}</p>
        <nav className="without-ai" aria-label={h.contents}>{sections.map(([id]) => <a className="btn" href={`#${id}`} key={id}>{h.sections[id]}</a>)}</nav></section>
      <div className="grid cols-2 guide">{sections.map(([id, entries]) => <section className="panel" id={id} aria-labelledby={`${id}-title`} key={id}>
        <h2 id={`${id}-title`}>{h.sections[id]}</h2>
        <ul>{entries.map(({ text, page, inside, tab, press, href, when }) => <li key={text}>
          <p>{text}</p>
          <p className="muted small">
            <Link href={PAGES[page]}>{h.page(t.nav[page])}</Link>{[inside, tab && h.tab(tab)].filter(Boolean).map(step => `, ${step}`)}. {h.press}:{" "}
            {press.map((name, i) => <Fragment key={name}>{i > 0 && `, ${h.then} `}<b>{href ? <Link href={href}>{name}</Link> : name}</b></Fragment>)}{/[.?!]$/.test(press.at(-1)!) ? "" : "."}{when && ` ${when}`}
          </p>
        </li>)}</ul>
      </section>)}</div>
    </main>
  </div>;
}
