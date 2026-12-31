/** A class competition on the board. It lives only on the screen: nothing here is stored or has to do with grades. */
export type Team = { name: string; score: number };
export const TEAM_COUNTS = [2, 3, 4];

/** Teams with no points yet; one left without a name takes the default. */
export const newTeams = (names: string[], defaultName: (n: number) => string): Team[] =>
  names.map((name, index) => ({ name: name.trim() || defaultName(index + 1), score: 0 }));

/** Adds the points to one team, or takes them back when negative, never below zero. */
export const addPoints = (teams: Team[], index: number, points: number): Team[] =>
  teams.map((team, at) => at === index ? { ...team, score: Math.max(0, team.score + points) } : team);

/** The highest score first. Equal scores share a place and the next one is skipped: 1, 1, 3. */
export const ranking = (teams: Team[]): (Team & { place: number })[] =>
  teams.map(team => ({ ...team, place: 1 + teams.filter(other => other.score > team.score).length })).sort((a, b) => a.place - b.place);
