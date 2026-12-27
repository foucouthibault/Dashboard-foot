import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import StandingsHistoryComponent from '@/components/StandingsHistoryComponent.vue'
import { getCompetitionMatches } from '@/api/matches'
import { useMatchesStore } from '@/stores/matches'
import type { Match, StandingRow, Team } from '@/types'

vi.mock('@/api/matches', () => ({ getCompetitionMatches: vi.fn() }))

const mockedGet = vi.mocked(getCompetitionMatches)

const PARIS: Team = { id: 1, name: 'Paris' }
const LENS: Team = { id: 2, name: 'Lens' }

const match = (matchday: number, home: number, away: number, status = 'FINISHED'): Match => ({
  id: matchday,
  utcDate: '2026-08-15T19:00:00Z',
  status,
  matchday,
  homeTeam: PARIS,
  awayTeam: LENS,
  score: { fullTime: { home, away } },
})

const row = (position: number, team: Team, playedGames = 2): StandingRow => ({
  position,
  team,
  points: 0,
  playedGames,
  won: 0,
  draw: 0,
  lost: 0,
  goalsFor: 0,
  goalsAgainst: 0,
  goalDifference: 0,
})

const ROWS = [row(1, PARIS), row(2, LENS)]

const mountHistory = (props: Record<string, unknown> = {}) =>
  mount(StandingsHistoryComponent, {
    props: { championshipId: '2015', season: '2026', rows: ROWS, ...props },
  })

// Lens gagne la 1re journée, Paris la 2e avec un plus gros score et passe devant
const load = async (matches: Match[] = [match(1, 0, 1), match(2, 3, 0)]) => {
  mockedGet.mockResolvedValue({ matches })
  await useMatchesStore().fetchMatches('2015')
}

describe('StandingsHistoryComponent', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    mockedGet.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('met le premier du classement en avant par défaut et résume sa courbe', async () => {
    await load()
    const wrapper = mountHistory()

    expect(wrapper.find('.equipe-nom').text()).toBe('Paris')
    expect(wrapper.find('.lecture').text()).toBe('Journée 2 · 1er · 3 pts')
    expect(wrapper.find('svg').attributes('aria-label')).toBe(
      'Paris : 2e après la journée 1, 1er après la journée 2, meilleur rang 1er',
    )
    expect(wrapper.findAll('.courbe')).toHaveLength(1)
  })

  it("suit l'équipe demandée, dans le graphique et le tableau", async () => {
    await load()
    const wrapper = mountHistory({ teamId: LENS.id })

    expect(wrapper.find('.equipe-nom').text()).toBe('Lens')
    const lignes = wrapper.findAll('tbody tr')
    expect(lignes.map((l) => l.findAll('td').map((c) => c.text()))).toEqual([
      ['1', '1', '3'],
      ['2', '2', '3'],
    ])
  })

  it('lit la journée survolée, puis revient à la dernière', async () => {
    await load()
    const wrapper = mountHistory()
    const svg = wrapper.find('svg')
    vi.spyOn(svg.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 620, 420))

    await svg.trigger('pointermove', { clientX: 50 })
    expect(wrapper.find('.lecture').text()).toBe('Journée 1 · 2e · 0 pt')
    expect(wrapper.find('.repere').exists()).toBe(true)

    await svg.trigger('pointerleave')
    expect(wrapper.find('.lecture').text()).toBe('Journée 2 · 1er · 3 pts')
    expect(wrapper.find('.repere').exists()).toBe(false)
  })

  it('reste lisible après une seule journée', async () => {
    await load([match(1, 1, 0)])
    const wrapper = mountHistory()

    expect(wrapper.find('.lecture').text()).toBe('Journée 1 · 1er · 3 pts')
    expect(wrapper.html()).not.toContain('NaN')
  })

  it("n'appelle jamais l'API lui-même", () => {
    const wrapper = mountHistory()

    expect(wrapper.text()).toContain('Aucun résultat')
    expect(mockedGet).not.toHaveBeenCalled()
  })

  it('renvoie à la saison des matchs quand une autre est choisie', async () => {
    await load()
    const wrapper = mountHistory({ season: '2025' })

    expect(wrapper.text()).toContain('que pour la saison 2026/2027')
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('annonce qu’une compétition à poules n’a pas d’évolution', async () => {
    await load()
    const wrapper = mountHistory({ rows: [row(1, PARIS), row(1, LENS)] })

    expect(wrapper.text()).toContain('compétition à poules')
  })

  it('affiche le chargement et l’erreur du classement', () => {
    expect(mountHistory({ loading: true }).text()).toContain("Chargement de l'évolution…")
    expect(mountHistory({ error: 'Impossible de charger le classement' }).text()).toBe(
      'Impossible de charger le classement',
    )
  })

  it("affiche l'erreur des matchs, dont l'absence de match terminé", async () => {
    await load([match(1, 0, 0, 'SCHEDULED')])

    expect(mountHistory().find('.etat-erreur').text()).toBe('Aucun match terminé disponible')
  })

  it('signale un écart avec le classement officiel, à nombre de matchs égal', async () => {
    await load()

    expect(mountHistory().find('.note').exists()).toBe(false)
    expect(
      mountHistory({ rows: [row(1, LENS), row(2, PARIS)] })
        .find('.note')
        .text(),
    ).toContain('Le classement officiel diffère')
  })
})
