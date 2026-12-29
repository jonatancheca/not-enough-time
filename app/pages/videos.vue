<script setup lang="ts">
import { CircleX, Clock3, Eye, EyeOff, Mic, ThumbsUp } from '@lucide/vue'
import { useTimedUndo } from '~/composables/useTimedUndo'
import { includesCategory } from '~/lib/contentRules'
import { lastPlayed } from '~/lib/playbackPositions'
import { hiddenReason } from '~/lib/hiddenVideos'
import { deferPersonalIntent, PersonalAccessExpired, resumePersonalIntents } from '~/lib/personalAccess'
import { createYouTubeApiClient, YouTubeApiError, type VideoPlaylist } from '~/lib/youtubeApi'
import { createYouTubeActions } from '~/lib/youtubeVote'
import { compareCatalogVideos, memoryCatalogCache, savedCatalogVideos, videoCatalogPage, type CatalogSelection, type CatalogCursor, type CatalogVideo, type HiddenReason } from '~/lib/videoCatalog'

useSeoMeta({ title: 'Mis vídeos - sin algoritmos · Not Enough Time' })
const { startupState, accountId, auth, personal, mockMode, readPositions, writePosition, catalogPage, invalidateCatalogLists, channelRule, hiddenVideoIds, syncState,
  error, refresh, voteClientId, requestVoteToken, setCachedVideoLike, setVideoHidden, undoVideoDiscard, disconnectAccount } = useYoutubeWatchload(true, true)
const cards = shallowRef<CatalogVideo[]>([])
const connected = computed(() => mockMode || auth.status.value === 'connected')
const activeOwner = computed(() => startupState.value === 'ready' && connected.value ? accountId.value : null)
const { positions, history, playback, positionError } = usePlaybackPositions(activeOwner, readPositions, writePosition)
const channels = computed(() => new Map(syncState.value?.snapshot?.subscriptions.map((channel) => [channel.id, channel.title])))
const loading = ref(false)
const more = ref(true)
const loadError = ref('')
const actionError = ref('')
const notice = ref('')
const busy = ref('')
interface PendingVote { id: string, fromDiscarded: boolean }
const pendingVotes = ref<PendingVote[]>([])
const pending = computed(() => pendingVotes.value.map(({ id }) => id))
const consentUrl = ref('')
const cancelConsent = shallowRef<(() => void) | null>(null)
const sentinel = ref<HTMLElement>()
const player = useTemplateRef('player')
const mobileLayout = ref(false)
const mobileExternalPlayer = ref(false)
const desktopExternalPlayer = ref(false)

let cache = memoryCatalogCache()
let cursor: CatalogCursor | undefined
let next: string | null = null
let epoch = 0
let voter: ReturnType<typeof createYouTubeActions> | undefined
let observer: IntersectionObserver | undefined
let resetRequired = false
const removedIds = reactive(new Set<string>())
const showDiscarded = ref(false)
const discarded = shallowRef<CatalogVideo[]>([])
const resumeCandidates = shallowRef<CatalogVideo[]>([])
const loadingDiscarded = ref(false)
const discardedError = ref('')
const visibleCards = computed(() => showDiscarded.value ? discarded.value : cards.value)
const external = computed(() => mobileLayout.value ? mobileExternalPlayer.value : desktopExternalPlayer.value)
const resume = computed(() => {
  const available = [...cards.value, ...resumeCandidates.value].filter(({ id }) => !removedIds.has(id) && !pending.value.includes(id))
  return lastPlayed(available.sort(compareCatalogVideos), history.value, (video) => video.id)
})
let previousScroll = 0

async function localCatalog(owner: string) {
  const client = import.meta.dev && mockMode
    ? (await import('~/lib/youtubeMock')).createMockYouTubeClient()
    : createYouTubeApiClient({ getAccessToken: auth.getAccessToken })
  const ids = [...channels.value.keys()].filter((id) => includesCategory(channelRule(id), 'long'))
  const reasons = new Map([...hiddenVideoIds.value].map((id) => [id, hiddenReason(owner, id)]))
  return { client, ids, reasons }
}

async function selectionVideos(owner: string, selection: CatalogSelection) {
  if (catalogPage) return (await catalogPage(null, selection)).videos
  const { client, ids, reasons } = await localCatalog(owner)
  return savedCatalogVideos(client, cache, ids, reasons, selection === 'resume' ? Object.keys(positions.value) : undefined)
}

const firstPageLoaded = ref(false)
watch([firstPageLoaded, () => Object.keys(positions.value).sort().join(',')], async ([ready], _, onCleanup) => {
  const owner = activeOwner.value
  if (!ready || !owner) return
  const loaded = new Set(cards.value.map(({ id }) => id))
  const missing = Object.keys(positions.value).some((id) => !loaded.has(id) && !removedIds.has(id))
  if (!missing) {
    resumeCandidates.value = []
    return
  }
  let current = true
  onCleanup(() => {
    current = false
  })
  try {
    const videos = await selectionVideos(owner, 'resume')
    if (current) resumeCandidates.value = videos
  } catch {
    // A failed lookup must not prevent playback of the loaded cards.
    if (current) resumeCandidates.value = []
  }
})

async function loadDiscarded() {
  const owner = activeOwner.value
  if (!owner || loadingDiscarded.value) return
  const generation = epoch
  loadingDiscarded.value = true
  discardedError.value = ''
  try {
    const videos = await selectionVideos(owner, 'discarded')
    if (generation === epoch) discarded.value = videos
  } catch {
    if (generation === epoch) discardedError.value = 'No se pudieron cargar los vídeos ocultados.'
  } finally {
    if (generation === epoch) loadingDiscarded.value = false
  }
}

async function toggleDiscarded() {
  if (busy.value) return
  actionError.value = ''
  if (!showDiscarded.value) {
    previousScroll = window.scrollY
    showDiscarded.value = true
    observer?.disconnect()
    discarded.value = []
    void loadDiscarded()
  } else {
    showDiscarded.value = false
    await nextTick()
    window.scrollTo({ top: previousScroll, behavior: 'instant' })
    observeEnd()
  }
}

const { entries: undoVideos, add: offerUndo, dismiss: dismissUndo, clear: clearUndos } =
  useTimedUndo<{ video: CatalogVideo, previous: HiddenReason | null, inDiscardedView: boolean }>()

async function undoDiscard(video: CatalogVideo, previous: HiddenReason | null) {
  if (busy.value || !accountId.value) return
  const generation = epoch
  busy.value = video.id
  actionError.value = ''
  try {
    await undoVideoDiscard(video.id, previous)
    if (epoch !== generation) return
    finishRestore(video)
    notice.value = `«${video.title}» recuperado.`
  } catch (cause) {
    if (epoch === generation) actionError.value = cause instanceof Error ? cause.message : 'No se pudo recuperar el vídeo. Vuelve a intentarlo.'
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

function finishRestore(video: CatalogVideo, playlist?: VideoPlaylist) {
  dismissUndo(video.id)
  discarded.value = discarded.value.filter((card) => card.id !== video.id)
  const inWatchLater = playlist === 'watch later - propia' ? !video.inWatchLater : video.inWatchLater
  if (playlist === 'Podcasts' || video.outsideCatalog || (!inWatchLater && video.watchLaterOnly)) return
  removedIds.delete(video.id)
  if (!cards.value.some((card) => card.id === video.id)) {
    cards.value = [...cards.value, { ...video, inWatchLater }].sort(compareCatalogVideos)
  }
}

function pendingKey(owner: string) {
  return 'not-enough-time:pending-watch-later:' + owner
}
function savePending(owner: string, votes: PendingVote[]) {
  pendingVotes.value = votes
  if (votes.length) sessionStorage.setItem(pendingKey(owner), JSON.stringify(votes))
  else sessionStorage.removeItem(pendingKey(owner))
}

function restart(loadImmediately = true) {
  epoch++
  cursor = undefined
  next = null
  resetRequired = false
  cache = memoryCatalogCache()
  cards.value = []
  firstPageLoaded.value = false
  resumeCandidates.value = []
  showDiscarded.value = false
  loadingDiscarded.value = false
  discarded.value = []
  more.value = true
  loading.value = false
  loadError.value = ''
  if (loadImmediately && accountId.value && connected.value) void load()
}

async function load() {
  const owner = accountId.value
  if (!owner || showDiscarded.value || loading.value || !more.value || player.value?.isOpen) return
  if (resetRequired) return restart()
  const generation = epoch
  loading.value = true
  loadError.value = ''
  try {
    let batch: CatalogVideo[]
    if (catalogPage) {
      const result = await catalogPage(next)
      if (epoch !== generation) return
      batch = result.videos
      next = result.next
      more.value = Boolean(next)
    } else {
      const { client, ids, reasons } = await localCatalog(owner)
      const result = await videoCatalogPage(client, cache, ids, reasons, cursor)
      if (epoch !== generation) return
      batch = result.videos
      cursor = result.cursor ?? undefined
      more.value = Boolean(cursor)
    }
    const seen = new Set([...cards.value.map((video) => video.id), ...pending.value, ...removedIds])
    cards.value = [...cards.value, ...batch.filter((video) => !seen.has(video.id))]
    firstPageLoaded.value = true
  } catch (cause) {
    if (epoch !== generation) return
    if (catalogPage && cause instanceof PersonalAccessExpired) {
      deferPersonalIntent(cause, 'videos-page', cards.value, next)
    }
    resetRequired = (cause as { statusCode?: number }).statusCode === 410 || (cause instanceof YouTubeApiError && cause.reason === 'invalidPageToken')
    loadError.value = resetRequired
      ? 'La sesión de paginación ha caducado. Vuelve a cargar los vídeos.'
      : 'No se pudieron cargar más vídeos de YouTube. Vuelve a intentarlo.'
  } finally {
    if (epoch === generation) {
      loading.value = false
      await nextTick()
      observeEnd()
    }
  }
}

function observeEnd() {
  observer?.disconnect()
  if (!showDiscarded.value && sentinel.value && more.value && !loadError.value && !player.value?.isOpen) observer?.observe(sentinel.value)
}

function youtubeActions() {
  const request = requestVoteToken && ((signal: AbortSignal) => requestVoteToken(signal, (url) => {
    consentUrl.value = url
  }))
  voter ??= createYouTubeActions(voteClientId.value, request, (cancel) => {
    cancelConsent.value = cancel
    consentUrl.value = ''
  })
  return voter
}

function removeCard(id: string) {
  removedIds.add(id)
  cards.value = cards.value.filter((video) => video.id !== id)
}

// «Continuar» siempre pertenece a Mis vídeos, incluso al consultar Ocultados.
function onResumeAction(action: 'like' | 'discard' | 'watchLater', video: CatalogVideo) {
  if (action === 'like') return vote(video.id, false)
  return hideOrSave(video, action === 'watchLater' ? 'watch later - propia' : undefined, false)
}

async function removeFromWatchLater(owner: string, id: string) {
  if (import.meta.dev && mockMode) {
    const { changeMockPlaylist } = await import('~/lib/youtubeMock')
    changeMockPlaylist('watch later - propia', id, false)
  } else await youtubeActions().removeFromWatchLater(owner, id)
}

async function hideOrSave(video: CatalogVideo, playlist?: VideoPlaylist, fromDiscarded = showDiscarded.value) {
  const owner = accountId.value
  if (!owner || busy.value) return
  const generation = epoch
  busy.value = video.id
  actionError.value = ''
  notice.value = ''
  const removing = playlist === 'watch later - propia' && video.inWatchLater
  let playlistChanged = false
  try {
    if (removing) {
      await removeFromWatchLater(owner, video.id)
    } else if (playlist) {
      if (import.meta.dev && mockMode) {
        const { changeMockPlaylist } = await import('~/lib/youtubeMock')
        changeMockPlaylist(playlist, video.id, true)
      } else {
        await youtubeActions().addToPlaylist(owner, playlist, video.id)
      }
    }
    if (epoch !== generation) return
    if (playlist) {
      playlistChanged = true
      cache.invalidateLists()
    }
    let previous: HiddenReason | null = null
    if (fromDiscarded) {
      if (removing) await invalidateCatalogLists?.()
      await undoVideoDiscard(video.id, removing ? null : 'playlist')
    } else if (removing) await invalidateCatalogLists?.()
    else previous = await setVideoHidden(video.id, true, Boolean(playlist))
    if (epoch !== generation) return

    if (fromDiscarded) {
      finishRestore(video, playlist)
    } else if (playlist === 'watch later - propia' && !(removing && video.watchLaterOnly)) {
      const update = (card: CatalogVideo) => card.id === video.id ? { ...card, inWatchLater: !removing } : card
      cards.value = cards.value.map(update)
      resumeCandidates.value = resumeCandidates.value.map(update)
    } else {
      removeCard(video.id)
    }
    if (!playlist && previous !== 'discard') {
      if (showDiscarded.value) discarded.value = [...discarded.value, video].sort(compareCatalogVideos)
      offerUndo(video.id, { video, previous, inDiscardedView: showDiscarded.value })
    }
    if (removing) notice.value = `«${video.title}» retirado de «${playlist}».`
    else if (playlist) notice.value = `«${video.title}» guardado en «${playlist}».`
    await nextTick()
    observeEnd()
  } catch (cause) {
    if (epoch === generation) {
      if (playlist && !playlistChanged) deferPersonalIntent(cause, 'videos-action', { kind: 'playlist', video, playlist, fromDiscarded })
      if (cause instanceof PersonalAccessExpired) return
      actionError.value = playlistChanged
        ? `YouTube ha actualizado «${playlist}», pero no se pudo guardar el cambio en la aplicación. Vuelve a intentarlo.`
        : cause instanceof Error ? cause.message : 'No se pudo guardar el cambio. Vuelve a intentarlo.'
    }
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

async function vote(id: string, fromDiscarded = showDiscarded.value) {
  const owner = accountId.value
  if (!owner || busy.value) return
  const generation = epoch
  busy.value = id
  actionError.value = ''
  notice.value = ''
  const actions = youtubeActions()
  const retry = pendingVotes.value.find((vote) => vote.id === id)
  if (retry) fromDiscarded = retry.fromDiscarded
  let liked = Boolean(retry)
  let writingCache = false
  try {
    if (!liked) {
      if (!mockMode) await actions.setLiked(owner, id, true)
      if (epoch !== generation) return
      liked = true
      savePending(owner, [...pendingVotes.value, { id, fromDiscarded }])
      if (!fromDiscarded) removeCard(id)
    }
    await removeFromWatchLater(owner, id)
    if (epoch !== generation) return
    writingCache = true
    await setCachedVideoLike(owner, id, new Date().toISOString(), fromDiscarded)
    if (epoch !== generation) return
    if (fromDiscarded) {
      discarded.value = discarded.value.filter((video) => video.id !== id)
      dismissUndo(id)
      removeCard(id)
    }
    cache.invalidateLists()
    cache.set('info:' + id, null)
    savePending(owner, pendingVotes.value.filter((item) => item.id !== id))
    notice.value = 'Me gusta guardado. Vídeo retirado del mosaico.'
    await nextTick()
    observeEnd()
  } catch (cause) {
    if (epoch === generation) {
      if (cause instanceof PersonalAccessExpired) {
        if (writingCache) savePending(owner, pendingVotes.value.filter((item) => item.id !== id))
        else deferPersonalIntent(cause, 'videos-action', { kind: 'vote', id, fromDiscarded })
        return
      }
      actionError.value = liked
        ? 'El «Me gusta» está guardado. Queda por completar la retirada o actualizar la caché.'
        : cause instanceof Error ? cause.message : 'No se pudo registrar el «Me gusta».'
    }
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

watch(activeOwner, async (owner) => {
  voter?.close()
  voter = undefined
  void player.value?.close()
  actionError.value = ''
  notice.value = ''
  busy.value = ''
  removedIds.clear()
  clearUndos()
  const saved: (string | PendingVote)[] = owner && import.meta.client ? JSON.parse(sessionStorage.getItem(pendingKey(owner)) ?? '[]') : []
  pendingVotes.value = saved.map((item) => typeof item === 'string' ? { id: item, fromDiscarded: false } : item)
  restart(!personal)
  if (personal && owner) {
    const generation = epoch
    const resumed = await resumePersonalIntents('videos-page', async (previous: CatalogVideo[], cursor: string | null) => {
      cards.value = previous
      next = cursor
      await load()
      if (resetRequired) restart()
    })
    if (epoch !== generation) return
    if (!resumed) void load()
    await resumePersonalIntents('videos-action', (
      intent: { fromDiscarded?: boolean } & ({ kind: 'playlist', video: CatalogVideo, playlist: VideoPlaylist } | { kind: 'vote', id: string })
    ) => intent.kind === 'playlist' ? hideOrSave(intent.video, intent.playlist, intent.fromDiscarded) : vote(intent.id, intent.fromDiscarded))
  }
}, { immediate: true })
watch(sentinel, observeEnd)
onMounted(() => {
  const mobile = window.matchMedia('(max-width: 767px), (orientation: landscape) and (pointer: coarse) and (max-height: 767px)')
  const updateLayout = () => {
    mobileLayout.value = mobile.matches
  }
  updateLayout()
  mobile.addEventListener('change', updateLayout)
  onScopeDispose(() => mobile.removeEventListener('change', updateLayout))
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void load()
    }, { rootMargin: '350px' })
    observeEnd()
  }
})
onScopeDispose(() => {
  epoch++
  observer?.disconnect()
  voter?.close()
})
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refresh" />
  <main v-else class="mx-auto max-w-7xl px-4 py-6 text-slate-800 sm:px-6">
    <header class="mb-6 flex flex-wrap items-center gap-x-3 gap-y-4 border-b border-slate-200 pb-5">
      <div class="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
        <AppLogo />
        <h1 class="text-2xl font-bold tracking-tight min-[360px]:text-3xl">
          {{ showDiscarded ? 'Ocultados' : 'Mis vídeos' }}<span v-if="!showDiscarded" :class="{ 'portrait:hidden': mobileLayout }"> - </span><span v-if="!showDiscarded" :class="{ 'portrait:block': mobileLayout }">sin algoritmos</span>
        </h1>
      </div>
      <BackToDashboardLink />
      <div v-if="connected" class="flex shrink-0 basis-full items-center gap-2 lg:basis-auto">
        <YouTubePlaybackToggle v-if="mobileLayout" v-model="mobileExternalPlayer" storage-key="videos:mobile-player" :compact="Boolean(resume)" />
        <YouTubePlaybackToggle v-else v-model="desktopExternalPlayer" storage-key="videos:desktop-player" />
        <button
          type="button" class="grid size-11 shrink-0 place-items-center rounded-md border border-slate-300 hover:bg-slate-100"
          :class="{ 'bg-slate-100 text-red-700': showDiscarded }" :aria-pressed="showDiscarded" :disabled="Boolean(busy)"
          :aria-label="showDiscarded ? 'Volver a mis vídeos' : 'Ver ocultados'"
          :title="showDiscarded ? 'Volver a mis vídeos' : 'Ver ocultados'" @click="toggleDiscarded"
        >
          <component :is="showDiscarded ? EyeOff : Eye" class="size-5" aria-hidden="true" />
        </button>
        <div v-if="resume" class="ml-auto flex shrink-0 items-center gap-2">
          <ResumeVideoActions :key="resume.id" :video="resume" :disabled="Boolean(busy) || loadingDiscarded" @select="onResumeAction" />
          <ResumeThumbnail :video="resume" :seconds="positions[resume.id]!" :external="external" @play="player?.open(resume, $event)" />
        </div>
      </div>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnectAccount"
    />
    <template v-else>
      <p v-if="positionError" role="status" class="text-red-800">{{ positionError }}</p>
      <p v-if="actionError" role="alert" class="sticky top-2 z-10 rounded-md border bg-white p-3 text-red-800">{{ actionError }}</p>
      <p role="status" class="sr-only">{{ notice }}</p>
      <div aria-live="polite" class="sticky top-2 z-10 max-h-[40dvh] overflow-y-auto">
        <div
          v-for="[id, { video, previous, inDiscardedView }] in undoVideos" v-show="!showDiscarded || (inDiscardedView && !loadingDiscarded)"
          :key="id" class="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm"
        >
          <span>Ocultado · {{ video.title }}</span>
          <button type="button" class="min-h-10 font-semibold underline" :disabled="Boolean(busy)" @click="undoDiscard(video, previous)">
            Deshacer
          </button>
        </div>
      </div>
      <button v-for="id in pending" v-show="!busy" :key="id" class="min-h-11 underline" type="button" @click="vote(id)">
        Completar retirada de «watch later - propia» · {{ id }}
      </button>
      <div v-if="cancelConsent && (!personal || consentUrl)" class="sticky top-2 z-10 flex flex-wrap gap-4 rounded-md border bg-white p-3 shadow">
        <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="underline">Abrir autorización de Google</a>
        <button type="button" class="underline" @click="cancelConsent()">Cancelar autorización</button>
      </div>
      <ul class="grid gap-x-5 gap-y-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <li v-for="video in visibleCards" :key="video.id" class="min-w-0">
          <VideoCatalogCardHeader
            :video="video" :position="positions[video.id]" :channel="video.channelTitle || channels.get(video.channelId)"
            :open-in-youtube="external" @play="player?.open(video, $event)"
          />
          <div class="video-actions grid grid-cols-2 gap-y-3 text-sm font-normal">
            <button v-if="showDiscarded" type="button" class="text-slate-700" :disabled="Boolean(busy)" @click="undoDiscard(video, null)">
              <Eye class="size-4 shrink-0" aria-hidden="true" /> Volver a mostrar
            </button>
            <button v-else type="button" class="text-slate-700" :disabled="Boolean(busy)" @click="hideOrSave(video)">
              <CircleX class="size-4 shrink-0" aria-hidden="true" /> No quiero verlo
            </button>
            <button type="button" class="font-semibold" :disabled="Boolean(busy)" :aria-label="'Me gusta · ' + video.title" @click="vote(video.id)">
              <ThumbsUp aria-hidden="true" class="size-4 shrink-0" /> Me gusta
            </button>
            <button type="button" class="text-slate-700" :disabled="Boolean(busy)" @click="hideOrSave(video, 'Podcasts')">
              <Mic class="size-4 shrink-0" aria-hidden="true" /> +podcasts
            </button>
            <button type="button" class="font-semibold text-slate-700" :disabled="Boolean(busy)" :aria-pressed="video.inWatchLater" @click="hideOrSave(video, 'watch later - propia')">
              <Clock3 class="size-4 shrink-0" aria-hidden="true" /> {{ video.inWatchLater ? 'En watch later' : '+ watch later' }}
            </button>
          </div>
        </li>
      </ul>
      <div v-if="showDiscarded" class="my-6 text-center">
        <p v-if="loadingDiscarded" role="status">Cargando ocultados…</p>
        <template v-else-if="discardedError">
          <p role="alert">{{ discardedError }}</p>
          <button type="button" class="min-h-11 font-semibold underline" @click="loadDiscarded">Reintentar</button>
        </template>
        <p v-else-if="!discarded.length" role="status">No hay vídeos ocultados.</p>
      </div>
      <div v-else ref="sentinel" class="mb-6 text-center" :class="cards.length ? 'mt-3' : 'mt-6'">
        <p v-if="loadError" role="alert">{{ loadError }}</p>
        <p v-if="loading" role="status">Cargando vídeos…</p>
        <button v-else-if="more" type="button" class="min-h-11 rounded border px-4 font-semibold" @click="load">
          {{ loadError ? 'Reintentar' : 'Cargar más vídeos' }}
        </button>
        <p v-else-if="!cards.length" role="status">No hay vídeos pendientes.</p>
      </div>
      <a href="https://www.youtube.com/" class="text-sm underline">YouTube</a>
    </template>
    <VideoPlayerDialog ref="player" :positions="positions" :playback="playback" @closed="observeEnd" />
  </main>
</template>

<style scoped>
.video-actions > button {
  @apply flex items-center gap-1 rounded px-1 text-left enabled:hover:bg-slate-100 disabled:opacity-50;
  min-height: 1.75rem;
}

@media (pointer: coarse) {
  .video-actions > button {
    min-height: 2.75rem;
    padding-block-end: 1rem;
  }

  .video-actions > button:nth-child(-n + 2) {
    padding-block: 1rem 0;
  }
}
</style>
