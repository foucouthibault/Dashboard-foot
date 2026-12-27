import { describe, it, expect } from 'vitest'
import { buildTeamForms } from '@/utils/teamForm'
import type { Match } from '@/types'

const A = 1
const B = 2
const HORS_CLASSEMENT = 99

let nextId = 1
const match = (
  day: number,
  homeId: number,
  home: number | null,
  away: number | null,
  awayId: number,
  matchday = day,
): Match => ({
  id: nextId++,
  utcDate: new Date(Date.UTC(2026, 7, day, 19)).toISOString(),
  status: 'FINISHED',
  matchday,
  homeTeam: { id: homeId, name: `Équipe ${homeId}` },
  awayTeam: { id: awayId, name: `Équipe ${awayId}` },
  score: { fullTime: { home, away } },
})

describe('buildTeamForms', () => {
  it("compte victoires, nuls et défaites, à domicile comme à l'extérieur", () => {
    const forms = buildTeamForms(
      [match(1, A, 2, 0, B), match(2, B, 1, 1, A), match(3, B, 3, 1, A), match(4, B, 0, 1, A)],
      [A, B],
    )

    expect(forms.get(A)).toEqual(['V', 'N', 'D', 'V'])
    expect(forms.get(B)).toEqual(['D', 'N', 'V', 'D'])
  })

  it('ne garde que les 5 derniers matchs, le plus récent à la fin', () => {
    const forms = buildTeamForms(
      [
        match(1, A, 0, 1, B),
        match(2, A, 1, 0, B),
        match(3, A, 1, 0, B),
        match(4, A, 1, 0, B),
        match(5, A, 1, 0, B),
        match(6, A, 0, 0, B),
      ],
      [A, B],
    )

    expect(forms.get(A)).toEqual(['V', 'V', 'V', 'V', 'N'])
  })

  it("place un match reporté à la date où il a été joué, pas dans sa journée d'origine", () => {
    const reporte = match(20, A, 0, 2, B, 1)
    const forms = buildTeamForms(
      [reporte, match(8, A, 1, 0, B, 2), match(15, A, 1, 1, B, 3)],
      [A, B],
    )

    expect(forms.get(A)).toEqual(['V', 'N', 'D'])
  })

  it('départage deux matchs à la même date par leur identifiant', () => {
    const premier = match(1, A, 1, 0, B)
    const second = match(1, A, 0, 1, B)

    expect(buildTeamForms([second, premier], [A, B]).get(A)).toEqual(['V', 'D'])
  })

  it('écarte un match sans score et un adversaire hors classement', () => {
    const forms = buildTeamForms(
      [
        match(1, A, 1, 0, B),
        match(2, A, null, null, B),
        match(3, A, 0, 4, HORS_CLASSEMENT),
        match(4, HORS_CLASSEMENT, 4, 0, A),
      ],
      [A, B],
    )

    expect(forms.get(A)).toEqual(['V'])
    expect(forms.has(HORS_CLASSEMENT)).toBe(false)
  })

  it('renvoie une forme vide pour une équipe sans match', () => {
    expect(buildTeamForms([], [A]).get(A)).toEqual([])
  })

  it('ne modifie pas la liste reçue', () => {
    const matches = [match(2, A, 1, 0, B), match(1, A, 0, 0, B)]
    const copie = [...matches]

    buildTeamForms(matches, [A, B])

    expect(matches).toEqual(copie)
  })
})
