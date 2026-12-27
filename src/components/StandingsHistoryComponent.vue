<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useLeagueData } from '@/composables/useLeagueData'
import { useMatchesStore } from '@/stores/matches'
import {
  buildStandingsHistory,
  differsFromOfficial,
  hasSingleTable,
  lastPoint,
} from '@/utils/standingsHistory'
import type { HistoryPoint } from '@/utils/standingsHistory'
import type { StandingRow } from '@/types'

interface Props {
  championshipId: string
  season: string
  rows: StandingRow[]
  teamId?: number | null
  loading?: boolean
  error?: string | null
}

const props = withDefaults(defineProps<Props>(), {
  teamId: null,
  loading: false,
  error: null,
})

// Lecture seule : les matchs sont chargés par MatchdayComponent, affiché sur la même page.
// Ne pas appeler fetchMatches ici, l'évolution ne doit coûter aucun appel.
const matchesStore = useMatchesStore()

const { leagueId } = useLeagueData(() => ({ id: props.championshipId, name: '' }))

const matchesSeason = computed(() => matchesStore.getSeason(props.championshipId))
const isOtherSeason = computed(
  () => matchesSeason.value !== null && matchesSeason.value !== props.season,
)
const isLoading = computed(() => props.loading || matchesStore.isLoading(props.championshipId))
const errorMessage = computed(() => props.error ?? matchesStore.getError(props.championshipId))

const histories = computed(() => {
  if (isOtherSeason.value || !hasSingleTable(props.rows)) return []
  return buildStandingsHistory(
    matchesStore.getFinishedMatches(props.championshipId),
    props.rows.map((row) => row.team),
    ['Liga', 'SerieA'].includes(leagueId.value) ? 'head-to-head' : 'goal-difference',
  )
})

const highlighted = computed(
  () => histories.value.find(({ team }) => team.id === props.teamId) ?? histories.value[0],
)
const others = computed(() => histories.value.filter((history) => history !== highlighted.value))
const points = computed<HistoryPoint[]>(() => highlighted.value?.points ?? [])
const differs = computed(() => differsFromOfficial(histories.value, props.rows))

// ── Le tracé, en unités du viewBox ──────────────────────────────────────────
const WIDTH = 620
const HEIGHT = 420
const PLOT = { left: 38, right: 556, top: 16, bottom: 386 }

const firstMatchday = computed(() => points.value[0]?.matchday ?? 1)
const lastMatchday = computed(() => lastPoint(points.value)?.matchday ?? 1)

const x = (matchday: number): number => {
  const span = lastMatchday.value - firstMatchday.value
  if (span === 0) return PLOT.right
  return PLOT.left + ((matchday - firstMatchday.value) / span) * (PLOT.right - PLOT.left)
}
const y = (position: number): number =>
  PLOT.top + ((position - 1) / Math.max(histories.value.length - 1, 1)) * (PLOT.bottom - PLOT.top)

const line = (history: HistoryPoint[]): string =>
  history.map((p) => `${x(p.matchday).toFixed(1)},${y(p.position).toFixed(1)}`).join(' ')

// Les extrémités et les multiples de 5, sauf ceux qui toucheraient la dernière graduation
const ticks = (first: number, last: number): number[] => {
  const middle = Array.from({ length: last }, (_, i) => i + 1).filter(
    (n) => n % 5 === 0 && n - first >= 2 && last - n >= 2,
  )
  return [...new Set([first, ...middle, last])]
}
const positionTicks = computed(() => ticks(1, histories.value.length))
const matchdayTicks = computed(() => ticks(firstMatchday.value, lastMatchday.value))

// ── La journée lue : celle survolée, la dernière sinon ──────────────────────
const hoveredMatchday = ref<number | null>(null)
watch(
  () => props.championshipId,
  () => {
    hoveredMatchday.value = null
  },
)
const current = computed(
  () => points.value.find((p) => p.matchday === hoveredMatchday.value) ?? lastPoint(points.value),
)

const onPointer = (event: PointerEvent): void => {
  const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
  const last = lastPoint(points.value)
  if (box.width === 0 || !last) return
  const pointerX = ((event.clientX - box.left) / box.width) * WIDTH
  const distance = (p: HistoryPoint): number => Math.abs(x(p.matchday) - pointerX)
  hoveredMatchday.value = points.value.reduce(
    (nearest, p) => (distance(p) < distance(nearest) ? p : nearest),
    last,
  ).matchday
}

const formatRank = (position: number): string => (position === 1 ? '1er' : `${position}e`)
const formatPoints = (value: number): string => `${value} ${value > 1 ? 'pts' : 'pt'}`

const summary = computed(() => {
  const first = points.value[0]
  const last = lastPoint(points.value)
  if (!highlighted.value || !first || !last) return ''
  const best = Math.min(...points.value.map((p) => p.position))
  return (
    `${highlighted.value.team.name} : ${formatRank(first.position)} après la journée ${first.matchday}, ` +
    `${formatRank(last.position)} après la journée ${last.matchday}, meilleur rang ${formatRank(best)}`
  )
})
</script>

<template>
  <div class="evolution">
    <p v-if="isOtherSeason" class="etat">
      L'évolution n'est disponible que pour la saison {{ matchesSeason }}/{{
        Number(matchesSeason) + 1
      }}. Choisissez sa tranche sur l'étagère.
    </p>

    <p v-else-if="isLoading" class="etat">Chargement de l'évolution…</p>

    <p v-else-if="errorMessage" class="etat etat-erreur">{{ errorMessage }}</p>

    <p v-else-if="props.rows.length > 0 && !hasSingleTable(props.rows)" class="etat">
      L'évolution n'est pas disponible pour une compétition à poules.
    </p>

    <p v-else-if="!highlighted || !current" class="etat">
      Aucun résultat pour retracer l'évolution de cette saison.
    </p>

    <template v-else>
      <div class="entete">
        <h2 class="equipe-nom">{{ highlighted.team.name }}</h2>
        <p class="lecture">
          Journée {{ current.matchday }} · {{ formatRank(current.position) }} ·
          {{ formatPoints(current.points) }}
        </p>
      </div>

      <p class="surtitre" aria-hidden="true">N°</p>
      <svg
        class="graphique"
        role="img"
        :aria-label="summary"
        :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
        @pointermove="onPointer"
        @pointerdown="onPointer"
        @pointerleave="hoveredMatchday = null"
      >
        <g v-for="position in positionTicks" :key="`rang-${position}`">
          <line
            class="grille"
            :x1="PLOT.left"
            :x2="PLOT.right"
            :y1="y(position)"
            :y2="y(position)"
          />
          <text
            class="graduation"
            :x="PLOT.left - 10"
            :y="y(position)"
            text-anchor="end"
            dominant-baseline="central"
          >
            {{ position }}
          </text>
        </g>
        <text
          v-for="matchday in matchdayTicks"
          :key="`journee-${matchday}`"
          class="graduation"
          :x="x(matchday)"
          :y="HEIGHT - 6"
          text-anchor="middle"
        >
          {{ matchday }}
        </text>

        <polyline
          v-for="history in others"
          :key="history.team.id"
          class="courbe"
          :points="line(history.points)"
        />

        <line
          v-if="hoveredMatchday !== null"
          class="repere"
          :x1="x(current.matchday)"
          :x2="x(current.matchday)"
          :y1="PLOT.top - 8"
          :y2="PLOT.bottom + 8"
        />

        <!-- Le liseré papier détache la courbe choisie de celles qu'elle croise -->
        <polyline class="courbe-lisere" :points="line(points)" />
        <polyline class="courbe-choisie" :points="line(points)" />
        <circle class="point" :cx="x(current.matchday)" :cy="y(current.position)" r="6" />
        <text
          class="rang-final"
          :x="PLOT.right + 12"
          :y="y(points[points.length - 1].position)"
          dominant-baseline="central"
        >
          {{ formatRank(points[points.length - 1].position) }}
        </text>
      </svg>
      <p class="surtitre axe-journee" aria-hidden="true">Journée</p>

      <p v-if="differs" class="note">
        Le classement officiel diffère pour certaines équipes : retrait de points ou règle de
        départage propre à la compétition.
      </p>

      <details class="detail">
        <summary class="detail-titre">Voir les positions en tableau</summary>
        <table class="tableau">
          <caption class="detail-legende">
            {{
              highlighted.team.name
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col">Journée</th>
              <th scope="col">Rang</th>
              <th scope="col">Pts</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="point in points" :key="point.matchday">
              <td>{{ point.matchday }}</td>
              <td>{{ point.position }}</td>
              <td>{{ point.points }}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </template>
  </div>
</template>

<style scoped>
.evolution {
  width: 100%;
}

.etat {
  padding: 2.5rem 0;
  max-width: 44ch;
  color: var(--encre-pale);
  font-size: 1rem;
  line-height: 1.5;
}

.entete {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  margin-bottom: 0.75rem;
}

.equipe-nom {
  font-family: var(--condense);
  font-weight: 700;
  font-size: 1.2rem;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}

.lecture {
  font-family: var(--chiffres);
  font-variant-numeric: tabular-nums;
  font-size: 0.92rem;
}

/* ── Le graphique ────────────────────────────────────────────────────── */
.graphique {
  display: block;
  width: 100%;
  height: auto;
  /* Le doigt lit le graphique en glissant ; la page défile toujours verticalement */
  touch-action: pan-y;
}

.grille {
  stroke: rgba(21, 28, 59, 0.16);
}

.graduation {
  font-family: var(--chiffres);
  font-size: 12px;
  fill: var(--encre-pale);
}

.courbe,
.courbe-lisere,
.courbe-choisie {
  fill: none;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.courbe {
  stroke: var(--encre-pale);
  stroke-width: 1.5;
  opacity: 0.32;
}

.courbe-lisere {
  stroke: var(--papier);
  stroke-width: 8;
}

.courbe-choisie {
  stroke: var(--rouge);
  stroke-width: 3.5;
}

.repere {
  stroke: var(--encre);
  opacity: 0.5;
}

.point {
  fill: var(--rouge);
  stroke: var(--papier);
  stroke-width: 2;
}

.rang-final {
  font-family: var(--chiffres);
  font-weight: 500;
  font-size: 15px;
  fill: var(--encre);
}

.axe-journee {
  margin-top: 0.35rem;
  text-align: right;
}

.note {
  margin-top: 0.75rem;
  max-width: 60ch;
  color: var(--encre-pale);
  font-size: 0.95rem;
  line-height: 1.5;
}

/* ── L'alternative en tableau ────────────────────────────────────────── */
.detail {
  margin-top: 1rem;
}

.detail-titre {
  padding: 0.5rem 0;
  font-family: var(--condense);
  font-weight: 700;
  font-size: 0.95rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  cursor: pointer;
}

.detail-legende {
  padding: 0.25rem 0.5rem 0.75rem;
  font-family: var(--condense);
  font-weight: 600;
  text-align: left;
  text-transform: uppercase;
}

.tableau {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

.tableau th {
  padding: 0 0.5rem 0.6rem;
  border-bottom: 2px solid var(--encre);
  font-family: var(--condense);
  font-weight: 700;
  font-size: 0.72rem;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--encre-pale);
}

.tableau td {
  padding: 0.45rem 0.5rem;
  border-bottom: 1px solid rgba(21, 28, 59, 0.16);
  font-family: var(--chiffres);
  font-variant-numeric: tabular-nums;
  font-size: 0.92rem;
  text-align: center;
}

.tableau tbody tr:nth-child(even) td {
  background: rgba(21, 28, 59, 0.045);
}

/* Le viewBox rétrécit avec l'écran : le texte grossit d'autant pour rester lisible */
@media (max-width: 640px) {
  .graduation {
    font-size: 21px;
  }

  .rang-final {
    font-size: 24px;
  }
}
</style>
