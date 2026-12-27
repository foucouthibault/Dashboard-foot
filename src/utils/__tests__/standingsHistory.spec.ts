import { describe, it, expect } from 'vitest'
import {
  buildStandingsHistory,
  differsFromOfficial,
  hasSingleTable,
  lastPoint,
} from '@/utils/standingsHistory'
import type { TeamHistory, TieBreak } from '@/utils/standingsHistory'
import type { Match, StandingRow, Team } from '@/types'

const A: Team = { id: 1, name: 'Auxerre' }
const B: Team = { id: 2, name: 'Brest' }
const C: Team = { id: 3, name: 'Caen' }
const D: Team = { id: 4, name: 'Dijon' }
const TEAMS = [A, B, C, D]

let nextId = 1
const match = (
  matchday: number,
  homeTeam: Team,
  home: number | null,
  away: number | null,
  awayTeam: Team,
  utcDate = '2026-08-15T19:00:00Z',
): Match => ({
  id: nextId++,
  utcDate,
  status: 'FINISHED',
  matchday,
  homeTeam,
  awayTeam,
  score: { fullTime: { home, away } },
})

const row = (position: number, team: Team, points: number, playedGames: number): StandingRow => ({
  position,
  team,
  points,
  playedGames,
  won: 0,
  draw: 0,
  lost: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  goalDifference: 0,
})

// Mini-championnat aller-retour complet, au classement final établi à la main :
// Brest 13 pts, Auxerre 10 pts, Caen 8 pts, Dijon 2 pts.
const SEASON = [
  match(1, A, 2, 0, B),
  match(1, C, 1, 0, D),
  match(2, B, 3, 0, C),
  match(2, D, 1, 1, A),
  match(3, A, 1, 0, C),
  match(3, B, 2, 1, D),
  match(4, B, 1, 0, A),
  match(4, D, 0, 0, C),
  match(5, C, 1, 1, B),
  match(5, A, 3, 0, D),
  match(6, C, 2, 0, A),
  match(6, D, 0, 4, B),
]
const OFFICIAL = [row(1, B, 13, 6), row(2, A, 10, 6), row(3, C, 8, 6), row(4, D, 2, 6)]

const positionsOf = (histories: TeamHistory[], team: Team) =>
  histories.find((h) => h.team.id === team.id)?.points.map((p) => p.position)

const finalOrder = (matches: Match[], teams: Team[], tieBreak?: TieBreak) =>
  buildStandingsHistory(matches, teams, tieBreak)
    .sort((a, b) => lastPoint(a.points)!.position - lastPoint(b.points)!.position)
    .map((h) => h.team.name)

describe('buildStandingsHistory', () => {
  it('retrouve le classement officiel à la fin du championnat', () => {
    const histories = buildStandingsHistory(SEASON, TEAMS)

    const final = histories.map(({ team, points }) => {
      const last = lastPoint(points)!
      return row(last.position, team, last.points, last.playedGames)
    })
    expect(final.sort((a, b) => a.position - b.position)).toEqual(OFFICIAL)
    expect(differsFromOfficial(histories, OFFICIAL)).toBe(false)
  })

  it('donne la position après chaque journée', () => {
    const histories = buildStandingsHistory(SEASON, TEAMS)

    expect(positionsOf(histories, A)).toEqual([1, 1, 1, 2, 1, 2])
    expect(positionsOf(histories, B)).toEqual([4, 2, 2, 1, 2, 1])
  })

  it("compte un match reporté dans sa journée d'origine", () => {
    const reporte = match(1, B, 1, 0, A, '2026-11-04T19:00:00Z')
    const histories = buildStandingsHistory([match(2, A, 1, 0, B), reporte], [A, B])

    expect(histories[0].points.map((p) => [p.matchday, p.points])).toEqual([
      [1, 0],
      [2, 3],
    ])
  })

  it('ignore les matchs sans journée, sans score ou contre une équipe hors classement', () => {
    const barragiste: Team = { id: 99, name: 'Barragiste' }
    const sansJournee = { ...match(1, A, 5, 0, B), matchday: null as unknown as number }

    const histories = buildStandingsHistory(
      [sansJournee, match(2, A, null, null, B), match(3, A, 0, 4, barragiste)],
      [A, B],
    )

    expect(histories.map((h) => h.points)).toEqual([[], []])
  })

  it('départage à la différence de buts, puis aux buts marqués, puis au nom', () => {
    expect(finalOrder([match(1, A, 1, 0, C), match(1, B, 3, 0, D)], TEAMS)).toEqual([
      'Brest',
      'Auxerre',
      'Caen',
      'Dijon',
    ])
    expect(finalOrder([match(1, A, 1, 0, C), match(1, B, 3, 2, D)], TEAMS)).toEqual([
      'Brest',
      'Auxerre',
      'Dijon',
      'Caen',
    ])
    expect(finalOrder([match(1, B, 0, 0, A)], [B, A])).toEqual(['Auxerre', 'Brest'])
  })

  it('départage aux confrontations directes une fois aller et retour joués', () => {
    // Auxerre et Brest finissent à 7 points : Auxerre gagne le duel, Brest a la meilleure différence
    const aller = [match(1, A, 1, 0, B), match(2, B, 6, 0, C), match(3, A, 1, 0, C)]
    const retour = [match(4, B, 0, 0, A), match(5, C, 0, 6, B), match(6, C, 1, 0, A)]
    const matches = [...aller, ...retour]

    expect(finalOrder(matches, [A, B, C], 'goal-difference')).toEqual(['Brest', 'Auxerre', 'Caen'])
    expect(finalOrder(matches, [A, B, C], 'head-to-head')).toEqual(['Auxerre', 'Brest', 'Caen'])
  })

  it('garde la différence de buts générale tant que le retour reste à jouer', () => {
    const matches = [match(1, A, 1, 0, B), match(2, B, 6, 0, C)]

    expect(finalOrder(matches, [A, B, C], 'head-to-head')).toEqual(['Brest', 'Auxerre', 'Caen'])
  })
})

describe('differsFromOfficial', () => {
  it('signale un retrait de points qui change le classement', () => {
    const penalise = [row(1, A, 10, 6), row(2, B, 9, 6), row(3, C, 8, 6), row(4, D, 2, 6)]

    expect(differsFromOfficial(buildStandingsHistory(SEASON, TEAMS), penalise)).toBe(true)
  })

  it("ne signale rien si l'une des sources a un match d'avance", () => {
    const enAvance = [row(1, A, 13, 7), row(2, B, 13, 6), row(3, C, 8, 7), row(4, D, 2, 6)]

    expect(differsFromOfficial(buildStandingsHistory(SEASON, TEAMS), enAvance)).toBe(false)
  })
})

describe('hasSingleTable', () => {
  it('distingue un championnat, des poules et un classement vide', () => {
    expect(hasSingleTable(OFFICIAL)).toBe(true)
    expect(hasSingleTable([row(1, A, 3, 1), row(1, B, 3, 1)])).toBe(false)
    expect(hasSingleTable([])).toBe(false)
  })
})
