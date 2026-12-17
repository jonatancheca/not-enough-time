<script setup lang="ts">
import {
  ArrowDownAZ,
  BarChart3,
  CalendarDays,
  CircleX,
  Clock3,
  Gauge,
  ListVideo,
  Mic,
  PlayCircle,
  RefreshCw,
  ChevronDown,
  TrendingUp,
  Trophy
} from '@lucide/vue'
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from 'vue'
import type { StateNoticeContent } from '~/components/StateNotice.vue'
import { selectWatchloadViewState } from '~/lib/watchloadView'
import { compareChannelNames, formatDuration, formatHours, formatInteger, getVideoWindow, isWithinWindow, WATCHLOAD_WINDOWS } from '~/lib/watchload'
import {
  compareDailyCapacitySeconds,
  normalizeDailyCapacityMinutes,
  type DailyCapacityStatus
} from '~/lib/viewingCapacity'
import type { VideoPlaylist } from '~/lib/youtubeApi'
import { createYouTubeActions } from '~/lib/youtubeVote'
import { matchesChannelRule } from '~/lib/contentRules'
import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from '~/lib/contentPreferences'
import type { PublishedVideo, SubscribedChannel } from '~/lib/youtubeTypes'

const {
  auth,
  channelRule,
  data,
  disconnectAccount,
  error,
  failedChannelIds,
  identityLoading,
  startupState,
  mockMode,
  personal,
  capacityMinutes,
  rankingByName,
  setRankingByName,
  saveMinutes,
  refresh,
  refreshing,
  syncState,
  hiddenVideoIds,
  setVideoHidden,
  voteClientId,
  restoreNewChannel,
  updateRule
} = useYoutubeWatchload(true)
const {
  connect,
  error: authError,
  reauthorize,
  status: authStatus
} = auth

const mediaLinks = [
  { to: '/videos/', label: 'Ver mis vídeos', shortLabel: 'Vídeos', icon: PlayCircle },
  { to: '/shorts/', label: 'Ver mis Shorts', shortLabel: 'Shorts', icon: PlayCircle },
  { to: '/podcasts/', label: 'Ver mis podcasts', shortLabel: 'Podcasts', icon: Mic }
]

const hasHydrated = ref(false)
const player = useTemplateRef('player')
const selectedWindow = ref<'day' | 'week' | 'month'>('month')
const formatOptions = [
  { key: 'all', label: 'Todos' },
  { key: 'vertical', label: 'Shorts' },
  { key: 'horizontal', label: 'Vídeos' },
  { key: 'hidden', label: 'Ocultados' }
] as const
const selectedFormat = ref<typeof formatOptions[number]['key']>('horizontal')
const includeLikedVideos = ref(false)
const { open: rankingOpen, remember: rememberRanking } = useStoredDisclosure('ranking-open')
const { open: recentVideosOpen, remember: rememberRecentVideos } = useStoredDisclosure('recent-videos-open')
const rankingFilter = ref('')
const channelView = ref<'included' | 'new' | 'excluded'>('included')
const newChannelsOnly = computed(() => channelView.value === 'new')
const excludedChannelsOnly = computed(() => channelView.value === 'excluded')
const rankingFilterInput = ref<HTMLInputElement | null>(null)
const excludedChannelsButton = ref<HTMLButtonElement | null>(null)
const newChannelsButton = ref<HTMLButtonElement | null>(null)
const savingRankingOrder = ref(false)
const rankingOrderBusy = computed(() => savingRankingOrder.value || (personal && refreshing.value))
const savingVideos = ref(new Set<string>())
const videoPlaylists: VideoPlaylist[] = ['Podcasts', 'watch later - propia']
const savingPlaylist = ref(false)
const playlistMessage = ref('')
let youtubeActions: ReturnType<typeof createYouTubeActions> | undefined
const savingRules = ref(new Set<string>())
const ruleRevision = ref(0)
const actionError = ref('')
const channelUndo = useTimedUndo<{ title: string, wasNew: boolean }>()
const recentUndo = useTimedUndo<string>()
const savingCapacity = ref(false)
const showConnectionHelp = ref(false)
const isDisconnecting = ref(false)
const connectionPanelProps = computed(() => ({
  personal,
  accountId: data.value?.accountId ?? null,
  authError: authError.value,
  linkConflict: 'linkConflict' in auth && auth.linkConflict.value,
  authStatus: authStatus.value,
  disconnecting: isDisconnecting.value,
  showHelp: showConnectionHelp.value
}))

const isRefreshing = computed(() => hasHydrated.value && refreshing.value)
const subscriptionsById = computed(() => {
  const entries = data.value?.subscriptions.map((channel) => [channel.id, channel] as const) ?? []
  return new Map<string, SubscribedChannel>(entries)
})
const capacityEstimate = computed(() => data.value?.dailyCapacityEstimate)
const capacityComparison = computed(() => {
  const seconds = capacityMinutes.value === null ? capacityEstimate.value?.seconds : capacityMinutes.value * 60
  return data.value && seconds !== undefined ? compareDailyCapacitySeconds(data.value.summary.requiredDailySeconds, seconds) : null
})
const viewState = computed(() => selectWatchloadViewState({
  authStatus: authStatus.value,
  mockMode,
  identityLoading: identityLoading.value,
  error: error.value,
  syncState: syncState.value,
  subscriptionCount: data.value?.subscriptions.length ?? 0,
  eligibleVideoCount: data.value?.videos.length ?? 0
}))

const windowOptions = [
  { key: 'month', label: '30 días' },
  { key: 'week', label: '7 días' },
  { key: 'day', label: '24 h' }
] as const
const windowLabels = {
  day: 'últimas 24 h',
  week: 'últimos 7 días',
  month: 'últimos 30 días',
  older: 'fuera'
} as const
const selectedWindowLabels = {
  day: 'las últimas 24 horas',
  week: 'los últimos 7 días',
  month: 'los últimos 30 días'
} as const

const capacityStatusLabels: Record<DailyCapacityStatus, string> = {
  sufficient: 'Capacidad suficiente',
  tight: 'Capacidad justa',
  deficit: 'Déficit de capacidad'
}

const capacityStatusClasses: Record<DailyCapacityStatus, string> = {
  sufficient: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  tight: 'border-amber-200 bg-amber-50 text-amber-800',
  deficit: 'border-red-200 bg-red-50 text-red-800'
}

const capacityDifferenceMessage = computed(() => {
  if (!capacityComparison.value) return ''
  const differenceSeconds = capacityComparison.value.differenceSeconds

  if (differenceSeconds > 0) {
    return `Sobran ${formatDifference(differenceSeconds)} al día`
  }

  if (differenceSeconds < 0) {
    return `Faltan ${formatDifference(differenceSeconds)} al día`
  }

  return 'Capacidad igual al ritmo requerido'
})

const visibleVideos = computed(() => {
  if (!data.value) {
    return []
  }

  const format = selectedFormat.value
  const hidden = format === 'hidden'
  const source = hidden ? (syncState.value?.snapshot?.videos ?? []) : data.value.videos
  const now = new Date()
  const rows = source.filter((video) =>
    isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS[selectedWindow.value])
    && hiddenVideoIds.value.has(video.id) === hidden
    && (includeLikedVideos.value || video.likedByMe !== true)
    && (hidden || format === 'all' || matchesChannelRule(video, channelRule(video.channelId), format))
  )
  return hidden ? rows.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)) : rows
})
const videos = useListPagination(() => visibleVideos.value, (video) => `video-${video.id}`)
function normalizeChannelName(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
}

const filteredRanking = computed(() => {
  const entries = data.value?.summary.channelRanking ?? []
  const query = normalizeChannelName(rankingFilter.value)
  const matches = entries.filter(({ channel }) => channelRule(channel.id).excluded === excludedChannelsOnly.value
    && (!newChannelsOnly.value || !data.value?.configuredChannelIds.has(channel.id))
    && (!query || normalizeChannelName(channel.title).includes(query)))
  return rankingByName.value ? matches.toSorted(compareChannelNames) : matches
})
const ranking = useListPagination(() => filteredRanking.value, (entry) => `ranking-${entry.channel.id}`)
const rankingRows = computed(() => ranking.items.map((entry) => ({
  entry,
  estimate: syncState.value?.snapshot?.channelUpdatedAt[entry.channel.id]
    ? data.value?.pendingByChannel.get(entry.channel.id)
    : undefined
})))
const videoListStatus = computed(() => visibleVideos.value.length === 0
  ? `No hay vídeos elegibles de ${selectedWindowLabels[selectedWindow.value]}.`
  : `Mostrando ${formatInteger(videos.offset + 1)}–${formatInteger(videos.offset + videos.items.length)} de ${formatVideoCount(visibleVideos.value.length)} de ${selectedWindowLabels[selectedWindow.value]}.`
)
const failedChannelNames = computed(() => {
  const failedIds = new Set(failedChannelIds.value)
  return data.value?.subscriptions
    .filter((channel) => failedIds.has(channel.id))
    .map((channel) => channel.title) ?? []
})
const stateNotice = computed<StateNoticeContent | null>(() => {
  if (viewState.value === 'syncing') {
    return { tone: 'blue', title: 'Sincronizando con YouTube', detail: 'Puedes seguir usando los datos guardados mientras termina.' }
  }

  if (viewState.value === 'stale') {
    return { tone: 'amber', title: 'Datos pendientes de actualizar', detail: 'Se muestran los últimos datos guardados. Pulsa «Actualizar» para consultar YouTube.' }
  }

  if (viewState.value === 'partial') {
    const names = failedChannelNames.value.join(', ')
    return {
      tone: 'amber',
      title: 'Resultado parcial',
      detail: names
        ? `Faltan ${formatInteger(failedChannelNames.value.length)} canales: ${names}. El resto de datos sigue disponible.`
        : 'Faltan algunos canales. El resto de datos sigue disponible.'
    }
  }

  if (viewState.value === 'recoverable_error') {
    return { tone: 'red', title: 'No se pudo actualizar', detail: 'Error recuperable. Comprueba la conexión y vuelve a intentarlo.' }
  }

  if (viewState.value === 'blocking_error') {
    return { tone: 'red', title: 'Sincronización bloqueada', detail: blockingErrorMessage(error.value?.kind) }
  }

  if (viewState.value === 'empty_subscriptions') {
    return { tone: 'blue', title: 'No hay suscripciones', detail: 'Suscríbete a canales en YouTube y vuelve a actualizar.' }
  }

  if (viewState.value === 'empty_eligible') {
    return { tone: 'blue', title: 'No hay vídeos elegibles', detail: 'Revisa las reglas por canal o vuelve a actualizar más tarde.' }
  }

  return null
})

const kpis = [
  { window: 'day', label: 'Últimas 24 h', icon: Clock3, accent: 'bg-red-500' },
  { window: 'week', label: 'Últimos 7 días', icon: CalendarDays, accent: 'bg-sky-500' },
  { window: 'month', label: 'Últimos 30 días', icon: BarChart3, accent: 'bg-emerald-500' }
] as const

const averageVideoDuration = computed(() => {
  const summary = data.value?.summary

  if (!summary || summary.videoCount === 0) {
    return 0
  }

  return summary.monthSeconds / summary.videoCount
})

function channelFor(video: PublishedVideo): SubscribedChannel | undefined {
  return subscriptionsById.value.get(video.channelId)
}

function videoWindowLabel(video: PublishedVideo): string {
  const windowKey = getVideoWindow(video.publishedAt, new Date())
  return windowLabels[windowKey]
}

function formatPublishedAt(dateIso: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(dateIso))
}

function formatPercent(value: number): string {
  return `${formatInteger(value)} %`
}

function formatVideoCount(value: number): string {
  return `${formatInteger(value)} ${value === 1 ? 'vídeo' : 'vídeos'}`
}

function formatChannelCount(value: number): string {
  return `${formatInteger(value)} ${value === 1 ? 'canal' : 'canales'}`
}

function formatDifference(seconds: number): string {
  const absoluteSeconds = Math.abs(seconds)

  if (absoluteSeconds > 0 && absoluteSeconds < 60) {
    return '< 1 min'
  }

  return formatDuration(absoluteSeconds)
}

async function updateCapacity(event: Event) {
  const input = event.target as HTMLInputElement
  savingCapacity.value = true
  actionError.value = ''
  try {
    if (!input.validity.badInput) {
      await saveMinutes(input.value === '' ? null : normalizeDailyCapacityMinutes(input.value))
    }
  } catch {
    actionError.value = 'No se pudo guardar la capacidad diaria. Vuelve a intentarlo.'
  } finally {
    input.value = String(capacityMinutes.value ?? '')
    savingCapacity.value = false
  }
}

async function toggleRankingOrder() {
  if (rankingOrderBusy.value) return
  savingRankingOrder.value = true
  actionError.value = ''
  try {
    await setRankingByName(!rankingByName.value)
  } catch {
    actionError.value = 'No se pudo guardar el orden de los canales. Vuelve a intentarlo.'
  } finally {
    savingRankingOrder.value = false
  }
}

function refreshData() {
  void refresh()
}

async function handleDisconnect() {
  isDisconnecting.value = true

  try {
    await disconnectAccount()
  } finally {
    isDisconnecting.value = false
  }
}

function blockingErrorMessage(kind?: string): string {
  if (kind === 'quota_exhausted') {
    return 'La cuota de YouTube está agotada. Espera a que se restablezca antes de reintentar.'
  }

  if (kind === 'invalid_response') {
    return 'YouTube devolvió datos no válidos. Vuelve a intentarlo más tarde.'
  }

  return error.value?.message ?? 'Los datos no están disponibles.'
}

onMounted(() => {
  hasHydrated.value = true
})

watch(
  () => data.value?.accountId,
  () => {
    recentUndo.clear()
    channelUndo.clear()
    youtubeActions?.close()
    youtubeActions = undefined
    playlistMessage.value = ''
    actionError.value = ''
    selectedFormat.value = 'horizontal'
    includeLikedVideos.value = false
    channelView.value = 'included'
    rankingFilter.value = ''
    ranking.page = 1
    videos.page = 1
  },
  { immediate: true }
)

async function openChannelInRanking(channelId: string) {
  const entry = data.value?.summary.channelRanking.find(({ channel }) => channel.id === channelId)
  if (!entry) return

  rankingOpen.value = true
  if (channelRule(channelId).excluded) channelView.value = 'excluded'
  else if (excludedChannelsOnly.value || data.value?.configuredChannelIds.has(channelId)) channelView.value = 'included'
  if (!normalizeChannelName(entry.channel.title).includes(normalizeChannelName(rankingFilter.value))) rankingFilter.value = ''
  await nextTick()
  await ranking.goToItem(entry)
}

function useStoredDisclosure(key: string) {
  const open = ref(true)
  const storageKey = APP_STORAGE_PREFIX + key
  onMounted(() => {
    try {
      open.value = getBrowserLocalStorage()?.getItem(storageKey) !== 'false'
    } catch { /* Use the default when device storage is unavailable. */ }
  })

  function remember(event: Event) {
    open.value = (event.currentTarget as HTMLDetailsElement).open
    try {
      getBrowserLocalStorage()?.setItem(storageKey, String(open.value))
    } catch { /* Keep the choice for this visit. */ }
  }

  return { open, remember }
}

function toggleChannelView(view: 'new' | 'excluded') {
  channelView.value = channelView.value === view ? 'included' : view
}

function clearRankingFilter() {
  rankingFilter.value = ''
  rankingFilterInput.value?.focus()
}

onScopeDispose(() => {
  hasHydrated.value = false
  youtubeActions?.close()
})

async function changeVideoVisibility(id: string, title: string, hidden: boolean, playlist?: VideoPlaylist) {
  if (savingVideos.value.has(id) || (playlist && savingPlaylist.value)) return
  const owner = data.value?.accountId
  if (!owner) return
  let addedToPlaylist = false
  if (playlist) savingPlaylist.value = true
  playlistMessage.value = ''
  savingVideos.value.add(id)
  actionError.value = ''
  try {
    if (playlist) {
      if (!mockMode) {
        youtubeActions ??= createYouTubeActions(voteClientId.value)
        await youtubeActions.addToPlaylist(owner, playlist, id)
      }
      if (import.meta.dev && mockMode) {
        const { changeMockPlaylist } = await import('~/lib/youtubeMock')
        changeMockPlaylist(playlist, id, true)
      }
      addedToPlaylist = true
      if (data.value?.accountId !== owner || !hasHydrated.value) return
    }
    await setVideoHidden(id, hidden, Boolean(playlist))
    if (data.value?.accountId !== owner || !hasHydrated.value) return
    recentUndo.dismiss(id)
    if (playlist) {
      playlistMessage.value = `«${title}» guardado en «${playlist}» y ocultado de recientes.`
    } else if (hidden) {
      recentUndo.add(id, title)
    }
  } catch (cause) {
    if (data.value?.accountId !== owner || !hasHydrated.value) return
    if (playlist) {
      actionError.value = addedToPlaylist
        ? `El vídeo está en «${playlist}», pero no se pudo ocultar. Vuelve a intentarlo.`
        : cause instanceof Error ? cause.message : `No se pudo guardar en «${playlist}». Vuelve a intentarlo.`
    } else {
      actionError.value = 'No se pudo guardar el cambio del vídeo. Vuelve a intentarlo.'
    }
  } finally {
    if (playlist) savingPlaylist.value = false
    savingVideos.value.delete(id)
  }
}

async function changeChannelRule(id: string, title: string, field: Parameters<typeof updateRule>[1], value: boolean, undoNew = false) {
  const owner = data.value?.accountId
  if (!owner || savingRules.value.has(id)) return
  const rowIndex = ranking.items.findIndex(({ channel }) => channel.id === id)
  savingRules.value.add(id)
  actionError.value = ''
  try {
    const wasNew = undoNew ? await restoreNewChannel(id) : await updateRule(id, field, value)
    if (!hasHydrated.value || data.value?.accountId !== owner) return
    if (field === 'excluded') {
      if (value) channelUndo.add(id, { title, wasNew: wasNew === true })
      else channelUndo.dismiss(id)
    }
    await nextTick()
    if (rowIndex >= 0 && !document.getElementById(`ranking-${id}`) && document.activeElement === document.body) {
      const row = ranking.items[Math.min(rowIndex, ranking.items.length - 1)]
      const filterButton = excludedChannelsOnly.value ? excludedChannelsButton.value : newChannelsButton.value
      const target = row ? document.getElementById(`ranking-${row.channel.id}`) : filterButton
      target?.focus({ preventScroll: true })
    }
  } catch {
    if (!hasHydrated.value || data.value?.accountId !== owner) return
    ruleRevision.value++
    actionError.value = 'No se pudo guardar la regla del canal. Vuelve a intentarlo.'
  } finally {
    savingRules.value.delete(id)
  }
}

watch([rankingFilter, rankingByName, channelView], () => {
  ranking.page = 1
})

watch([selectedWindow, selectedFormat, includeLikedVideos], () => {
  videos.page = 1
})
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refreshData" />
  <div v-else class="min-h-screen bg-slate-50">
    <main class="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-5 sm:px-6 lg:px-8">
      <header class="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex shrink-0 items-center gap-4">
          <AppLogo />
          <div>
            <h1 class="text-2xl font-bold uppercase tracking-tight text-slate-800 sm:text-3xl">Not Enough Time</h1>
            <p v-if="mockMode" class="mt-1 text-xs font-semibold text-violet-800">Fixture de desarrollo</p>
          </div>
        </div>

        <div class="-m-1.5 flex min-w-0 items-center gap-1 overflow-x-auto p-1.5 md:gap-3">
          <ThemePreferenceSelect class="shrink-0" />
          <nav aria-label="Vídeos, Shorts y podcasts" class="flex shrink-0 items-center gap-1 max-sm:portrait:min-w-0 max-sm:portrait:flex-1 md:gap-3">
            <NuxtLink
              v-for="link in mediaLinks" :key="link.to" :to="link.to" :aria-label="link.label"
              class="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-red-700 px-1 text-center text-sm font-semibold text-white hover:bg-red-800 max-sm:portrait:flex-1 max-sm:portrait:whitespace-normal max-[375px]:portrait:px-0 max-[360px]:portrait:text-xs min-[375px]:px-2.5 md:px-4"
            >
              <component :is="link.icon" class="hidden size-4 md:block" aria-hidden="true" />
              <span class="max-sm:portrait:[overflow-wrap:anywhere] md:hidden">{{ link.shortLabel }}</span><span class="hidden md:inline">{{ link.label }}</span>
            </NuxtLink>
          </nav>
          <button
            v-if="data"
            type="button"
            class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md bg-slate-950 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-wait disabled:opacity-60 min-[480px]:landscape:px-4 sm:px-4"
            :disabled="isRefreshing"
            title="Actualizar datos de YouTube"
            @click="refreshData"
          >
            <RefreshCw class="size-4" :class="{ 'animate-spin': isRefreshing }" aria-hidden="true" />
            <span class="sr-only min-[480px]:landscape:not-sr-only sm:not-sr-only">Actualizar</span>
          </button>
        </div>
      </header>

      <YoutubeConnectionPanel
        v-if="!mockMode && authStatus !== 'connected'"
        v-bind="connectionPanelProps"
        @connect="connect"
        @disconnect="handleDisconnect"
        @reauthorize="reauthorize"
      />
      <p v-if="actionError" role="alert" class="text-sm text-red-800">{{ actionError }}</p>
      <p v-if="personal && error && !syncState?.error" role="alert" class="text-sm text-red-800">{{ error.message }}</p>
      <StateNotice
        v-if="viewState !== 'partial'"
        :notice="stateNotice"
        :refreshing="isRefreshing"
        :retryable="['recoverable_error', 'stale', 'empty_subscriptions'].includes(viewState)"
        @retry="refreshData"
      />

      <template v-if="data">
        <details class="group min-w-0 rounded-md border border-slate-200 bg-white shadow-soft">
          <summary class="cursor-pointer list-none rounded-md p-5">
            <h2 class="flex items-center gap-2 text-lg font-semibold text-slate-950">
              <BarChart3 class="size-5 shrink-0 text-sky-600" aria-hidden="true" />
              Actividad y capacidad diaria
              <ChevronDown class="ml-auto size-5 transition-transform group-open:rotate-180" aria-hidden="true" />
            </h2>
          </summary>
          <div class="grid gap-5 border-t border-slate-200 p-4 sm:p-5">
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <article
                v-for="kpi in kpis"
                :key="kpi.label"
                class="rounded-md border border-slate-200 bg-white p-4"
              >
                <div class="flex items-start justify-between gap-4">
                  <div>
                    <p class="text-sm font-medium text-slate-500">{{ kpi.label }}</p>
                    <p class="mt-2 text-3xl font-semibold text-slate-950">{{ formatHours(data.summary.requiredByWindow[kpi.window].seconds) }}</p>
                    <p class="mt-1 text-sm text-slate-500">{{ formatVideoCount(data.summary.requiredByWindow[kpi.window].videoCount) }} sin descartar</p>
                  </div>
                  <div :class="['flex size-11 items-center justify-center rounded-md text-white', kpi.accent]">
                    <component :is="kpi.icon" class="size-5" aria-hidden="true" />
                  </div>
                </div>
              </article>
              <article aria-labelledby="capacity-estimate-title" class="rounded-md border border-slate-200 bg-white p-4">
                <h3 id="capacity-estimate-title" class="text-sm font-medium text-slate-500">Capacidad diaria estimada</h3>
                <p v-if="capacityEstimate" class="mt-2 text-3xl font-semibold text-slate-950">
                  {{ formatDifference(capacityEstimate.seconds) }}/día
                </p>
                <p v-else class="mt-2 text-lg font-semibold text-slate-950">Sin estimación</p>
                <p v-if="capacityEstimate?.partial" class="mt-1 text-sm text-slate-500">Estimación parcial</p>
              </article>
            </div>
            <section aria-labelledby="daily-capacity-title" class="border-t border-slate-200 pt-4">
              <h3 id="daily-capacity-title" class="flex items-center gap-2 text-lg font-semibold text-slate-950">
                <TrendingUp class="size-5 text-emerald-500" aria-hidden="true" />
                Capacidad diaria
              </h3>
              <div class="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div class="min-w-0 rounded-md border border-slate-200 p-4">
                  <label for="daily-capacity" class="text-sm font-medium text-slate-700">
                    Minutos disponibles al día
                  </label>
                  <p id="daily-capacity-help" class="mt-1 text-xs text-slate-600">
                    Deja el campo vacío para estimar tu capacidad a partir de lo visto en los últimos 30 días.
                  </p>
                  <div class="mt-2 flex items-center gap-3">
                    <input
                      id="daily-capacity"
                      :value="capacityMinutes"
                      :disabled="savingCapacity || (personal && refreshing)"
                      type="number"
                      min="0"
                      step="1"
                      inputmode="numeric"
                      class="h-11 min-w-0 flex-1 rounded-md border border-slate-300 px-3 text-lg font-semibold text-slate-950 transition focus-visible:border-red-500 focus-visible:ring-2 focus-visible:ring-red-100"
                      aria-describedby="daily-capacity-help"
                      @change="updateCapacity"
                    >
                    <span class="text-sm font-medium text-slate-500">min/día</span>
                  </div>
                  <p class="mt-2 text-xs text-slate-500">
                    {{ personal ? 'Se guarda en el servidor de esta instalación.' : 'Se guarda en este navegador para esta cuenta.' }}
                  </p>
                  <dl class="mt-4 grid gap-2 border-t border-slate-200 pt-3 text-sm">
                    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                      <dt class="text-slate-600">Canales activos</dt>
                      <dd class="font-semibold tabular-nums text-slate-950">
                        {{ formatInteger(data.summary.channelBreakdown.length) }}
                      </dd>
                    </div>
                    <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                      <dt class="text-slate-600">Vídeo medio</dt>
                      <dd class="font-semibold tabular-nums text-slate-950">
                        {{ formatDuration(averageVideoDuration) }}
                      </dd>
                    </div>
                  </dl>
                </div>
                <div class="rounded-md bg-slate-950 p-4 text-white">
                  <div class="flex items-center gap-2">
                    <Gauge class="size-5 text-amber-300" aria-hidden="true" />
                    <p class="text-sm font-medium text-slate-300">Ritmo diario requerido</p>
                  </div>
                  <p class="mt-3 text-3xl font-semibold">
                    {{ formatDuration(data.summary.requiredDailySeconds) }}/día
                  </p>
                  <p class="mt-2 text-sm text-slate-300">
                    {{ formatHours(data.summary.requiredByWindow.month.seconds) }} en los últimos 30 días, excluidos los vídeos descartados.
                  </p>
                </div>
                <div v-if="capacityComparison" class="rounded-md border p-4 sm:col-span-2 lg:col-span-1" :class="capacityStatusClasses[capacityComparison.status]" aria-live="polite">
                  <p class="text-sm font-semibold">{{ capacityStatusLabels[capacityComparison.status] }}</p>
                  <p class="mt-2 text-xl font-semibold">{{ capacityDifferenceMessage }}</p>
                  <p class="mt-1 text-sm">
                    Cobertura: {{ formatPercent(capacityComparison.coveragePercent) }}
                  </p>
                  <figure
                    v-if="capacityComparison.status === 'deficit'"
                    aria-label="Reparto del tiempo diario requerido"
                    class="mt-4 flex flex-wrap items-center gap-3 sm:gap-4"
                  >
                    <div
                      aria-hidden="true"
                      class="capacity-pie size-16 shrink-0 rounded-full sm:size-20"
                      :style="{ '--coverage': `${capacityComparison.coveragePercent}%` }"
                    />
                    <figcaption class="min-w-0 flex-1 text-sm text-slate-800">
                      <dl class="grid gap-2">
                        <div class="flex flex-wrap items-baseline justify-between gap-x-2">
                          <dt class="inline-flex items-center gap-2">
                            <span aria-hidden="true" class="size-2.5 rounded-full bg-slate-800" />
                            Cubierto
                          </dt>
                          <dd class="font-semibold">{{ formatDifference(capacityComparison.capacitySeconds) }}</dd>
                        </div>
                        <div class="flex flex-wrap items-baseline justify-between gap-x-2">
                          <dt class="inline-flex items-center gap-2">
                            <span aria-hidden="true" class="size-2.5 rounded-full bg-red-500" />
                            Por cubrir
                          </dt>
                          <dd class="font-semibold">{{ formatDifference(capacityComparison.differenceSeconds) }}</dd>
                        </div>
                      </dl>
                    </figcaption>
                  </figure>
                </div>
                <div v-else class="rounded-md border border-slate-200 p-4 sm:col-span-2 lg:col-span-1" aria-live="polite">
                  <p class="text-sm font-semibold">Sin estimación</p>
                  <p class="mt-2 text-sm text-slate-600">Falta una referencia de visionado. Puedes introducir tus minutos para comparar la capacidad con el ritmo diario.</p>
                </div>
              </div>
            </section>
          </div>
        </details>

        <details id="channel-rules" class="group min-w-0 rounded-md border border-slate-200 bg-white shadow-soft" :open="rankingOpen" @toggle="rememberRanking">
          <summary class="cursor-pointer list-none rounded-md p-5">
            <h2 class="flex items-center gap-2 text-lg font-semibold text-slate-950">
              <Trophy class="size-5 shrink-0 text-amber-500" aria-hidden="true" />
              Canales
              <ChevronDown class="ml-auto size-5 transition-transform group-open:rotate-180" aria-hidden="true" />
            </h2>
          </summary>
          <div class="border-y border-slate-200 px-5 py-3 text-sm text-slate-600">
            {{ formatChannelCount(data.subscriptions.length) }} · {{ formatVideoCount(data.summary.videoCount) }} en 30 días
            · Actualizado {{ formatPublishedAt(data.generatedAt) }}
            <p class="mt-1">La franja roja superior muestra la cuota mensual y la verde inferior, el visto estimado del canal.</p>
          </div>
          <div class="flex flex-wrap items-end gap-3 border-b border-slate-200 px-5 py-3 portrait:grid portrait:grid-cols-[minmax(0,1fr)_auto] portrait:items-center">
            <ListPagination
              label="Paginación superior de canales"
              class="portrait:col-span-full portrait:grid portrait:grid-cols-[auto_minmax(0,1fr)_auto] portrait:[&>span]:whitespace-normal portrait:[&>span]:text-center"
              :page="ranking.page"
              :page-count="ranking.pageCount"
              silent
              @change="ranking.goToPage"
            />
            <button
              type="button"
              class="inline-flex h-10 items-center gap-2 rounded-md border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-50 portrait:h-auto portrait:min-h-10 portrait:justify-self-start portrait:py-1 portrait:text-left"
              :aria-pressed="rankingByName"
              :aria-disabled="rankingOrderBusy"
              @click="toggleRankingOrder"
            >
              <component :is="rankingByName ? ArrowDownAZ : Trophy" class="size-4 shrink-0" aria-hidden="true" />
              {{ rankingByName ? 'ordenado por nombre' : 'ordenado por ranking' }}
            </button>
            <button
              ref="newChannelsButton" type="button" :aria-pressed="newChannelsOnly"
              class="h-10 rounded-md border px-3 text-sm font-semibold portrait:justify-self-end"
              :class="newChannelsOnly ? 'border-slate-950 bg-slate-950 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'"
              @click="toggleChannelView('new')"
            >
              Nuevos
            </button>
            <button
              ref="excludedChannelsButton" type="button" :aria-pressed="excludedChannelsOnly"
              class="h-10 rounded-md border px-3 text-sm font-semibold portrait:col-span-full portrait:justify-self-start"
              :class="excludedChannelsOnly ? 'border-slate-950 bg-slate-950 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'"
              @click="toggleChannelView('excluded')"
            >
              Ver excluidos
            </button>
            <div role="search" class="relative ml-auto w-full text-sm portrait:col-span-full sm:landscape:w-56">
              <label for="channel-filter" class="sr-only">Filtrar por nombre del canal</label>
              <input
                id="channel-filter" ref="rankingFilterInput" v-model="rankingFilter"
                type="text" role="searchbox" inputmode="search" autocorrect="off" autocapitalize="none" spellcheck="false"
                placeholder="Filtrar por nombre del canal"
                class="h-10 w-full rounded-md border border-slate-300 py-2 pl-3 pr-10 text-slate-950 placeholder:text-gray-500"
              >
              <button
                v-if="rankingFilter" type="button" aria-label="Vaciar filtro de canales"
                class="absolute right-0 top-0 flex h-10 w-10 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
                @click="clearRankingFilter"
              >
                <CircleX class="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <p role="status" class="px-5 text-sm text-slate-600">
            <span class="sr-only">{{ rankingByName ? 'Canales ordenados por nombre.' : 'Canales ordenados por ranking.' }}</span>
            <span v-if="rankingFilter.trim() || newChannelsOnly || excludedChannelsOnly" class="block py-2">
              <template v-if="filteredRanking.length">{{ formatChannelCount(filteredRanking.length) }}</template>
              <template v-else-if="newChannelsOnly && !rankingFilter.trim()">No quedan canales sin configurar.</template>
              <template v-else-if="excludedChannelsOnly && !rankingFilter.trim()">No hay canales excluidos.</template>
              <template v-else>Ningún canal coincide con la búsqueda.</template>
            </span>
          </p>
          <div aria-live="polite" class="sticky top-2 z-10 max-h-[40dvh] overflow-y-auto">
            <div v-for="[id, { title, wasNew }] in channelUndo.entries" :key="id" class="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm">
              <span>Canal excluido · {{ title }}</span>
              <button type="button" class="min-h-10 font-semibold underline" :disabled="savingRules.has(id) || isRefreshing" @click="changeChannelRule(id, title, 'excluded', false, wasNew)">
                Deshacer
              </button>
            </div>
          </div>
          <div class="divide-y divide-slate-100">
            <article
              v-for="{ entry, estimate } in rankingRows"
              :id="`ranking-${entry.channel.id}`"
              :key="entry.channel.id"
              :aria-labelledby="`ranking-title-${entry.channel.id}`"
              tabindex="-1"
              class="grid gap-4 p-5 focus-visible:rounded-md sm:grid-cols-[minmax(0,1fr)_160px]"
            >
              <div class="flex min-w-0 gap-4">
                <img
                  :src="entry.channel.avatarUrl"
                  alt=""
                  class="size-12 shrink-0 rounded-md object-cover"
                >
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <h3 :id="`ranking-title-${entry.channel.id}`" :aria-label="entry.channel.title" class="truncate text-base font-semibold text-slate-950">
                      <a
                        :href="entry.channel.url" target="_blank" rel="noreferrer" class="inline-block min-h-6 hover:underline"
                        :aria-label="`Abrir canal ${entry.channel.title} en YouTube (se abre en una pestaña nueva)`"
                      >
                        {{ entry.channel.title }}
                      </a>
                    </h3>
                    <span class="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                      {{ formatVideoCount(entry.videoCount) }}
                    </span>
                  </div>
                  <p class="mt-1 truncate text-sm text-slate-500">
                    Último publicado: {{ entry.latestVideo?.title ?? 'Sin vídeos recientes' }}
                  </p>
                  <ChannelRankingBar :share-of-month="entry.shareOfMonth" :watched-percent="estimate?.watchedPercent" />
                </div>
              </div>
              <ChannelRankingMetrics
                :published-hours="formatHours(entry.monthSeconds)" :month-share="formatPercent(entry.monthPercent)"
                :estimate="estimate"
              >
                <ChannelRuleControls
                  :key="ruleRevision" :confirm-all="newChannelsOnly"
                  class="sm:col-span-2" :channel-title="entry.channel.title" :rule="channelRule(entry.channel.id)"
                  :disabled="savingRules.has(entry.channel.id) || isRefreshing"
                  @rule-change="(field, value) => changeChannelRule(entry.channel.id, entry.channel.title, field, value)"
                />
              </ChannelRankingMetrics>
            </article>
          </div>
          <ListPagination
            label="Paginación de canales"
            :page="ranking.page"
            :page-count="ranking.pageCount"
            class="border-t border-slate-200 p-5"
            @change="ranking.goToPage"
          />
        </details>

        <section
          class="rounded-md border border-slate-200 bg-white shadow-soft"
          aria-labelledby="recent-videos-title"
        >
          <details class="group" :open="recentVideosOpen" @toggle="rememberRecentVideos">
            <summary class="cursor-pointer list-none rounded-md p-5">
              <h2 id="recent-videos-title" class="flex items-center gap-2 text-lg font-semibold text-slate-950">
                <ListVideo class="size-5 shrink-0 text-sky-500" aria-hidden="true" />
                Vídeos recientes
                <ChevronDown class="ml-auto size-5 transition-transform group-open:rotate-180" aria-hidden="true" />
              </h2>
            </summary>
            <div class="flex flex-wrap items-center gap-3 border-y border-slate-200 px-5 py-3 portrait:grid">
              <div
                class="grid grid-cols-3 rounded-md border border-slate-200 bg-slate-50 p-1"
                role="group"
                aria-label="Periodo de publicación de los vídeos recientes"
              >
                <button
                  v-for="option in windowOptions"
                  :key="option.key"
                  type="button"
                  class="h-9 rounded-md px-3 text-sm font-semibold transition"
                  :class="selectedWindow === option.key ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-950'"
                  :aria-pressed="selectedWindow === option.key"
                  @click="selectedWindow = option.key"
                >
                  {{ option.label }}
                </button>
              </div>
              <div class="flex flex-wrap gap-2 portrait:grid portrait:grid-cols-3" role="group" aria-label="Formato de vídeos recientes">
                <div
                  v-for="option in formatOptions" :key="option.key"
                  class="inline-flex max-w-full items-center gap-2"
                  :class="{ 'portrait:col-span-full portrait:flex-wrap': option.key === 'hidden' }"
                >
                  <button
                    type="button" :aria-pressed="selectedFormat === option.key"
                    class="min-h-10 rounded-md border px-3 text-sm font-semibold portrait:flex-1 portrait:px-2"
                    :class="selectedFormat === option.key ? 'border-slate-950 bg-slate-950 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50'"
                    @click="selectedFormat = option.key"
                  >
                    {{ option.label }}
                  </button>
                  <ListPagination
                    v-if="option.key === 'hidden'"
                    label="Paginación superior de vídeos recientes"
                    :page="videos.page" :page-count="videos.pageCount"
                    silent compact
                    @change="videos.goToPage"
                  />
                </div>
              </div>
              <button
                type="button"
                class="min-h-10 rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 sm:landscape:ml-auto"
                :aria-pressed="includeLikedVideos"
                :title="includeLikedVideos ? 'Ocultar vídeos con Me gusta' : 'Incluir vídeos con Me gusta'"
                @click="includeLikedVideos = !includeLikedVideos"
              >
                {{ includeLikedVideos ? 'mostrando todos' : 'mostrando sin megusta' }}
              </button>
            </div>
            <div aria-live="polite">
              <p v-if="playlistMessage" class="px-5 py-2 text-sm text-slate-700">{{ playlistMessage }}</p>
              <div v-for="[id, title] in recentUndo.entries" :key="id" class="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm">
                <span>Ocultado · {{ title }}</span>
                <button
                  type="button" class="min-h-10 font-semibold underline" :disabled="savingVideos.has(id) || isRefreshing"
                  @click="changeVideoVisibility(id, title, false)"
                >
                  Deshacer
                </button>
              </div>
            </div>
            <div v-if="videos.items.length" class="grid gap-3 bg-slate-50 p-2.5 sm:gap-4 sm:p-5">
              <article
                v-for="video in videos.items"
                :id="`video-${video.id}`"
                :key="video.id"
                :aria-labelledby="`video-title-${video.id}`"
                tabindex="-1"
                class="recent-video-card grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-xl border border-slate-300 bg-white p-3 shadow-sm sm:gap-5 sm:p-4"
              >
                <button
                  type="button" class="recent-video-thumbnail col-span-full block w-full rounded-lg"
                  :aria-label="`Reproducir ${video.title}`" @click="player?.open(video, $event)"
                >
                  <img :src="video.thumbnailUrl" alt="" loading="lazy" decoding="async" class="aspect-video w-full rounded-lg bg-slate-100 object-cover">
                </button>
                <div class="recent-video-info col-span-full grid min-w-0 content-center items-center gap-2">
                  <span class="justify-self-start rounded-md bg-[color:CanvasText] px-2 py-1 text-xs font-semibold text-[color:Canvas] [grid-area:period]">
                    {{ videoWindowLabel(video) }}
                  </span>
                  <time :datetime="video.publishedAt" class="text-sm text-slate-500 [grid-area:date]">
                    {{ formatPublishedAt(video.publishedAt) }}
                  </time>
                  <span class="inline-flex items-center gap-1.5 justify-self-end text-sm tabular-nums text-slate-600 [grid-area:duration]">
                    <Clock3 class="size-4 shrink-0" aria-hidden="true" />
                    <span class="sr-only">Duración</span>
                    <span>{{ formatDuration(video.durationSeconds) }}</span>
                  </span>
                  <div class="min-w-0 [grid-area:description]">
                    <h3 :id="`video-title-${video.id}`" class="text-base font-semibold leading-snug text-slate-950 [overflow-wrap:anywhere] sm:text-lg">
                      {{ video.title }}
                    </h3>
                    <div v-if="channelFor(video)" class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <a
                        :href="channelFor(video)?.url || `https://www.youtube.com/channel/${encodeURIComponent(video.channelId)}`"
                        target="_blank" rel="noreferrer"
                        class="inline-flex min-h-8 max-w-full items-center rounded-sm font-medium text-slate-700 underline underline-offset-2 hover:text-red-700 [overflow-wrap:anywhere]"
                      >
                        <span>{{ channelFor(video)?.title }}<span class="sr-only"> en YouTube (se abre en una pestaña nueva)</span></span>
                      </a>
                      <button
                        type="button"
                        class="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 font-semibold text-slate-700 hover:text-red-700 hover:underline"
                        :aria-label="`Ver en Canales a ${channelFor(video)?.title}`"
                        @click="openChannelInRanking(video.channelId)"
                      >
                        <Trophy class="size-4" aria-hidden="true" />
                        Ver en Canales
                      </button>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm [grid-area:hide] max-[360px]:gap-x-2 max-[360px]:text-xs">
                    <button
                      type="button" class="inline-flex min-h-9 items-center gap-1 text-slate-600 underline underline-offset-2 hover:text-red-700 disabled:opacity-50 md:min-h-6"
                      :disabled="savingVideos.has(video.id) || isRefreshing"
                      @click="changeVideoVisibility(video.id, video.title, selectedFormat !== 'hidden')"
                    >
                      <CircleX v-if="selectedFormat !== 'hidden'" class="size-4 shrink-0" aria-hidden="true" />
                      {{ selectedFormat === 'hidden' ? 'Volver a mostrar' : 'No quiero verlo' }}
                    </button>
                    <template v-if="selectedFormat !== 'hidden'">
                      <button
                        v-for="playlist in videoPlaylists" :key="playlist"
                        type="button" class="inline-flex min-h-9 items-center gap-1 font-semibold text-slate-700 underline underline-offset-2 hover:text-red-700 disabled:opacity-50 md:min-h-6"
                        :disabled="savingVideos.has(video.id) || savingPlaylist || isRefreshing"
                        @click="changeVideoVisibility(video.id, video.title, true, playlist)"
                      >
                        <component :is="playlist === 'Podcasts' ? Mic : Clock3" class="size-4 shrink-0" aria-hidden="true" />
                        + {{ playlist === 'watch later - propia' ? 'watch later' : playlist }}
                      </button>
                    </template>
                  </div>
                  <a
                    :href="video.url"
                    target="_blank"
                    rel="noreferrer"
                    :aria-label="`Ver en YouTube: ${video.title} de ${channelFor(video)?.title ?? 'canal desconocido'} (se abre en una pestaña nueva)`"
                    class="inline-flex min-h-11 items-center justify-center gap-2 justify-self-end rounded-md bg-red-700 px-3 text-sm font-semibold text-white [grid-area:youtube] hover:bg-red-800"
                  >
                    <PlayCircle class="size-4 shrink-0" aria-hidden="true" />
                    Ver en YouTube
                  </a>
                </div>
              </article>
            </div>
            <div
              v-if="visibleVideos.length === 0"
              class="border-t border-slate-100 p-5 text-sm text-slate-600"
            >
              {{ selectedFormat === 'hidden' ? 'No hay vídeos ocultados para este filtro y periodo.' : 'No hay vídeos para este filtro y periodo.' }}
            </div>

            <p id="video-list-status" class="sr-only" aria-live="polite" aria-atomic="true">
              {{ videoListStatus }}
            </p>

            <ListPagination
              label="Paginación de vídeos recientes"
              :page="videos.page"
              :page-count="videos.pageCount"
              class="border-t border-slate-200 p-5"
              @change="videos.goToPage"
            />
          </details>
        </section>
        <VideoPlayerDialog :key="data.accountId" ref="player" />
      </template>
    </main>

    <footer class="mx-auto w-full max-w-7xl space-y-6 px-4 pb-5 sm:px-6 lg:px-8">
      <FirefoxInstallHelp />
      <StateNotice
        v-if="viewState === 'partial'"
        :notice="stateNotice"
        :refreshing="isRefreshing"
        :retryable="false"
      />
      <YoutubeConnectionPanel
        v-if="!mockMode && authStatus === 'connected'"
        v-bind="connectionPanelProps"
        @close-help="showConnectionHelp = false"
        @disconnect="handleDisconnect"
        @show-help="showConnectionHelp = true"
      />
      <p v-if="personal && authStatus === 'connected' && authError" role="alert" class="text-sm text-red-800">{{ authError }}</p>
      <div class="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-200 pt-4 text-sm text-slate-600">
        <p class="basis-full">Not Enough Time calcula sus propias métricas a partir de los datos de YouTube.</p>
        <a
          href="https://www.youtube.com/"
          target="_blank"
          rel="noreferrer"
          class="inline-flex min-h-6 min-w-6 items-center py-1 font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-red-600"
        >
          Datos obtenidos mediante YouTube Data API<span class="sr-only"> (se abre en una pestaña nueva)</span>
        </a>
        <NuxtLink
          to="/privacy/"
          class="inline-flex min-h-6 min-w-6 items-center py-1 font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-red-600"
        >
          Aviso de privacidad
        </NuxtLink>
        <NuxtLink
          to="/terms/"
          class="inline-flex min-h-6 min-w-6 items-center py-1 font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 transition hover:text-red-600"
        >
          Términos de uso
        </NuxtLink>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.recent-video-card {
  container: recent-video / inline-size;
}

.recent-video-info {
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    "period period"
    "date duration"
    "description description"
    "hide hide"
    "youtube youtube";
}

@container recent-video (min-width: 40rem) {
  .recent-video-thumbnail {
    grid-column: 1;
    width: clamp(10rem, 19cqi, 15rem);
  }

  .recent-video-info {
    grid-column: 2;
  }
}

@container recent-video (min-width: 62rem) {
  .recent-video-info {
    grid-template-columns: auto auto minmax(0, 1fr) 160px;
    grid-template-areas:
      "period date hide duration"
      "description description description youtube";
  }
}

.capacity-pie {
  background: conic-gradient(theme('backgroundColor.slate-800') var(--coverage), theme('colors.red.500') 0);
}
</style>
