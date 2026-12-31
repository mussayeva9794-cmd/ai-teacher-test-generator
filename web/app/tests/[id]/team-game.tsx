"use client";

import { useState, type MouseEventHandler } from "react";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { addPoints, newTeams, ranking, TEAM_COUNTS, type Team } from "@/lib/team-game";

type Texts = { p: Dictionary["testPage"] };

export function TeamSetup({ p, onStart, onCancel }: Texts & { onStart: (teams: Team[]) => void; onCancel: () => void }) {
  const [count, setCount] = useState(TEAM_COUNTS[0]);
  return <form className="team-setup" onSubmit={event => { event.preventDefault(); onStart(newTeams(new FormData(event.currentTarget).getAll("team").map(String), p.teamName)); }}>
    <h2>{p.teamsPlay}</h2>
    <p id="team-count">{p.teamsCount}</p>
    <div className="tabs" role="group" aria-labelledby="team-count">{TEAM_COUNTS.map(value =>
      <button type="button" key={value} className={value === count ? "active" : ""} aria-pressed={value === count} onClick={() => setCount(value)}>{value}</button>)}</div>
    <p className="muted">{p.teamsHint}</p>
    <div className="team-names">{Array.from({ length: count }, (_, i) => <label className="field" key={i}>{p.teamName(i + 1)}<input name="team" maxLength={24} autoComplete="off" placeholder={p.teamName(i + 1)} /></label>)}</div>
    <div className="board-done"><button type="submit" className="btn primary">{p.teamsStart}</button><button type="button" className="btn" onClick={onCancel}>{p.teamsCancel}</button></div>
  </form>;
}

export function TeamScores({ p, teams, onChange, onClick }: Texts & { teams: Team[]; onChange: (teams: Team[]) => void; onClick: MouseEventHandler }) {
  return <div className="board-teams" data-team-keys onClick={onClick}>{teams.map(({ name, score }, i) => <div className="board-team" role="group" aria-label={name} key={i}>
    <span className="team-live" aria-live="polite" aria-atomic="true"><span className="team-name">{name}</span> <b className="team-score">{score}</b></span>
    {/* Not disabled at zero: a disabled button would drop the keyboard focus. */}
    <button type="button" className="btn team-minus" aria-label={p.teamMinus(name)} aria-disabled={score === 0} onClick={() => onChange(addPoints(teams, i, -1))}>−1</button>
    <button type="button" className="btn primary team-plus" aria-label={p.teamPlus(name)} onClick={() => onChange(addPoints(teams, i, 1))}>+1</button>
  </div>)}</div>;
}

export function TeamResult({ p, teams }: Texts & { teams: Team[] }) {
  const ranked = ranking(teams), first = ranked.filter(team => team.place === 1).map(team => team.name);
  return <>
    <h2>{first.length > 1 ? p.teamsTie(first.join(", ")) : p.teamsWinner(first[0])}</h2>
    <ol className="team-ranking">{ranked.map(({ name, score, place }, i) => <li key={i} className={place === 1 ? "team-first" : ""}><span className="muted">{p.teamPlace(place)}</span> <span>{name}</span> <b>{score}</b></li>)}</ol>
  </>;
}
