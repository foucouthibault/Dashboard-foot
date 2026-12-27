import type { Match, StandingRow, Team } from '@/types'

/** Situation d'une équipe à l'issue d'une journée. */
export interface HistoryPoint {
  matchday: number
  position: number
  points: number
  playedGames: number
}

export interface TeamHistory {
  team: Team
  points: HistoryPoint[]
}

/**
 * Départage de deux équipes à égalité de points :
 * - `goal-difference` : différence de buts générale, puis buts marqués ;
 * - `head-to-head` : d'abord les confrontations directes (Liga, Serie A), une fois que les
 *   équipes à égalité ont joué tous leurs matchs entre elles.
 */
export type TieBreak = 'goal-difference' | 'head-to-head'

interface Tally {
  team: Team
  points: number
  playedGames: number
  goalsFor: number
  goalDifference: number
}

interface PlayedMatch {
  matchday: number
  homeId: number
  awayId: number
  home: number
  away: number
}

/** Situation actuelle : celle de la dernière journée. */
export const lastPoint = (points: HistoryPoint[]): HistoryPoint | undefined =>
  points[points.length - 1]

/** Faux pour une compétition à poules (Coupe du monde) : chaque poule a son propre premier. */
export const hasSingleTable = (rows: StandingRow[]): boolean =>
  rows.filter((row) => row.position === 1).length === 1

/** Écarte les matchs sans journée ni score, et ceux d'une équipe hors classement (barrages). */
const toPlayedMatches = (matches: Match[], teamIds: Set<number>): PlayedMatch[] =>
  matches.flatMap(({ matchday, homeTeam, awayTeam, score }) => {
    const { home, away } = score.fullTime
    if (!matchday || home === null || away === null) return []
    if (!teamIds.has(homeTeam.id) || !teamIds.has(awayTeam.id)) return []
    return [{ matchday, homeId: homeTeam.id, awayId: awayTeam.id, home, away }]
  })

const computeTallies = (teams: Team[], matches: PlayedMatch[]): Tally[] => {
  const tallies = new Map<number, Tally>(
    teams.map((team) => [
      team.id,
      { team, points: 0, playedGames: 0, goalsFor: 0, goalDifference: 0 },
    ]),
  )
  const record = (teamId: number, scored: number, conceded: number): void => {
    const tally = tallies.get(teamId)
    if (!tally) return
    tally.playedGames += 1
    tally.goalsFor += scored
    tally.goalDifference += scored - conceded
    if (scored > conceded) tally.points += 3
    else if (scored === conceded) tally.points += 1
  }
  for (const { homeId, awayId, home, away } of matches) {
    record(homeId, home, away)
    record(awayId, away, home)
  }
  return [...tallies.values()]
}

const compareOverall = (a: Tally, b: Tally): number =>
  b.goalDifference - a.goalDifference ||
  b.goalsFor - a.goalsFor ||
  a.team.name.localeCompare(b.team.name, 'fr')

const sortTied = (tied: Tally[], matches: PlayedMatch[], tieBreak: TieBreak): Tally[] => {
  if (tied.length > 1 && tieBreak === 'head-to-head') {
    const ids = new Set(tied.map((tally) => tally.team.id))
    const between = matches.filter((m) => ids.has(m.homeId) && ids.has(m.awayId))
    // Aller et retour entre toutes les équipes concernées
    if (between.length === tied.length * (tied.length - 1)) {
      const direct = new Map(
        computeTallies(
          tied.map((tally) => tally.team),
          between,
        ).map((tally) => [tally.team.id, tally]),
      )
      return [...tied].sort((a, b) => {
        const directA = direct.get(a.team.id)
        const directB = direct.get(b.team.id)
        if (!directA || !directB) return compareOverall(a, b)
        return (
          directB.points - directA.points ||
          directB.goalDifference - directA.goalDifference ||
          compareOverall(a, b)
        )
      })
    }
  }
  return [...tied].sort(compareOverall)
}

const rank = (teams: Team[], matches: PlayedMatch[], tieBreak: TieBreak): Tally[] => {
  const byPoints = new Map<number, Tally[]>()
  for (const tally of computeTallies(teams, matches)) {
    byPoints.set(tally.points, [...(byPoints.get(tally.points) ?? []), tally])
  }
  return [...byPoints.entries()]
    .sort(([a], [b]) => b - a)
    .flatMap(([, tied]) => sortTied(tied, matches, tieBreak))
}

/**
 * Recalcule la position de chaque équipe après chaque journée, à partir des résultats.
 * Un match reporté compte dans sa journée d'origine, pas à la date où il a été joué : la
 * dernière position est donc celle du classement actuel.
 */
export const buildStandingsHistory = (
  matches: Match[],
  teams: Team[],
  tieBreak: TieBreak = 'goal-difference',
): TeamHistory[] => {
  const played = toPlayedMatches(matches, new Set(teams.map((team) => team.id)))
  const matchdays = [...new Set(played.map((m) => m.matchday))].sort((a, b) => a - b)
  const histories = new Map<number, TeamHistory>(
    teams.map((team) => [team.id, { team, points: [] }]),
  )

  for (const matchday of matchdays) {
    const soFar = played.filter((m) => m.matchday <= matchday)
    rank(teams, soFar, tieBreak).forEach(({ team, points, playedGames }, index) => {
      histories.get(team.id)?.points.push({ matchday, position: index + 1, points, playedGames })
    })
  }

  return [...histories.values()]
}

/**
 * Vrai si le classement officiel, établi sur les mêmes matchs, range les équipes autrement
 * (retrait de points, critère de départage propre à la compétition). Faux tant que les deux
 * sources n'ont pas le même nombre de matchs joués : l'une est seulement en avance sur l'autre.
 */
export const differsFromOfficial = (histories: TeamHistory[], rows: StandingRow[]): boolean => {
  const last = new Map(histories.map(({ team, points }) => [team.id, lastPoint(points)]))
  const sameMatches = rows.every((row) => last.get(row.team.id)?.playedGames === row.playedGames)
  return sameMatches && rows.some((row) => last.get(row.team.id)?.position !== row.position)
}
