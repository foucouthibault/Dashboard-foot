import { defineStore } from 'pinia'
import { cacheTtlFor } from '@/api/serverStatus'
import { ref } from 'vue'
import { getCompetitionMatches } from '@/api/matches'
import type { Match } from '@/types'

const CACHE_TTL = 5 * 60 * 1000 // 5 minutes

interface CacheEntry {
  matches: Match[]
  matchday: number
  // Tous les matchs terminés de la saison (évolution du classement)
  finished: Match[]
  // Année de début de la saison reçue ("2026"), ou null si aucune date n'est lisible
  season: string | null
  fetchedAt: number
  // Courte si la donnée vient de la copie de secours du backend (cacheTtlFor)
  ttl: number
}

// Le backend ne renvoie que la saison en cours, sans la nommer : son année de début est
// celle du premier match, à venir compris.
const seasonOf = (matches: Match[]): string | null => {
  const years = matches
    .map((m) => new Date(m.utcDate).getUTCFullYear())
    .filter((year) => !Number.isNaN(year))
  return years.length > 0 ? String(Math.min(...years)) : null
}

export const useMatchesStore = defineStore('matches', () => {
  const cache = ref<Record<string, CacheEntry>>({})
  const loading = ref<Record<string, boolean>>({})
  const error = ref<Record<string, string | null>>({})

  const isStale = (competitionId: string): boolean => {
    const entry = cache.value[competitionId]
    if (!entry) return true
    return Date.now() - entry.fetchedAt > entry.ttl
  }

  const fetchMatches = async (competitionId: string): Promise<void> => {
    if (!isStale(competitionId)) return

    loading.value[competitionId] = true
    error.value[competitionId] = null

    try {
      const data = await getCompetitionMatches(competitionId)
      const all = data.matches ?? []
      const finished = all.filter((m: Match) => m.status === 'FINISHED')

      if (finished.length === 0) {
        error.value[competitionId] = 'Aucun match terminé disponible'
        cache.value[competitionId] = {
          matches: [],
          matchday: 0,
          finished: [],
          season: seasonOf(all),
          fetchedAt: Date.now(),
          ttl: cacheTtlFor(data, CACHE_TTL),
        }
        return
      }

      const maxMatchday = Math.max(...finished.map((m: Match) => m.matchday ?? 0))
      cache.value[competitionId] = {
        matches: finished.filter((m: Match) => m.matchday === maxMatchday),
        matchday: maxMatchday,
        finished,
        season: seasonOf(all),
        fetchedAt: Date.now(),
        ttl: cacheTtlFor(data, CACHE_TTL),
      }
    } catch (err) {
      console.error('Erreur matches', err)
      error.value[competitionId] = 'Impossible de charger les matchs'
    } finally {
      loading.value[competitionId] = false
    }
  }

  const getMatches = (competitionId: string): Match[] => cache.value[competitionId]?.matches ?? []

  const getMatchday = (competitionId: string): number => cache.value[competitionId]?.matchday ?? 0

  const getFinishedMatches = (competitionId: string): Match[] =>
    cache.value[competitionId]?.finished ?? []

  const getSeason = (competitionId: string): string | null =>
    cache.value[competitionId]?.season ?? null

  const isLoading = (competitionId: string): boolean => loading.value[competitionId] ?? false

  const getError = (competitionId: string): string | null => error.value[competitionId] ?? null

  return {
    fetchMatches,
    getMatches,
    getMatchday,
    getFinishedMatches,
    getSeason,
    isLoading,
    getError,
  }
})
