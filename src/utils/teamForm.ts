import type { Match } from '@/types'

/** Résultat d'un match pour une équipe : victoire, nul ou défaite. */
export type FormResult = 'V' | 'N' | 'D'

const FORM_LENGTH = 5

const resultOf = (scored: number, conceded: number): FormResult => {
  if (scored === conceded) return 'N'
  return scored > conceded ? 'V' : 'D'
}

/**
 * Résultats des 5 derniers matchs terminés de chaque équipe, du plus ancien au plus récent.
 * Le tri suit la date et non la journée : un match reporté compte au moment où il a été joué.
 * Les matchs sans score, ou contre une équipe hors classement (barrages), sont écartés.
 */
export const buildTeamForms = (matches: Match[], teamIds: number[]): Map<number, FormResult[]> => {
  const results = new Map<number, FormResult[]>(teamIds.map((id) => [id, []]))
  const byDate = [...matches].sort(
    (a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate) || a.id - b.id,
  )

  for (const { homeTeam, awayTeam, score } of byDate) {
    const { home, away } = score.fullTime
    const homeResults = results.get(homeTeam.id)
    const awayResults = results.get(awayTeam.id)
    if (home === null || away === null || !homeResults || !awayResults) continue
    homeResults.push(resultOf(home, away))
    awayResults.push(resultOf(away, home))
  }

  return new Map([...results].map(([id, all]) => [id, all.slice(-FORM_LENGTH)]))
}
