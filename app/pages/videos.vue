<script setup lang="ts">
import { ArrowLeft, CircleX, Clock3, Mic, ThumbsUp } from '@lucide/vue'
import { useTimedUndo } from '~/composables/useTimedUndo'
import { includesCategory } from '~/lib/contentRules'
import { hiddenReason } from '~/lib/hiddenVideos'
import { createYouTubeApiClient, YouTubeApiError, type VideoPlaylist } from '~/lib/youtubeApi'
import { createYouTubeActions } from '~/lib/youtubeVote'
import { compareCatalogVideos, memoryCatalogCache, videoCatalogPage, type CatalogCursor, type CatalogVideo, type HiddenReason } from '~/lib/videoCatalog'

useSeoMeta({ title: 'Mis vídeos - sin algoritmos · Not Enough Time' })
const { startupState, accountId, auth, personal, mockMode, catalogPage, invalidateCatalogLists, channelRule, hiddenVideoIds, syncState,
  error, refresh, voteClientId, requestVoteToken, setCachedVideoLike, setVideoHidden, undoVideoDiscard, disconnectAccount } = useYoutubeWatchload(true, true)
const cards = shallowRef<CatalogVideo[]>([])
const connected = computed(() => mockMode || auth.status.value === 'connected')
const channels = computed(() => new Map(syncState.value?.snapshot?.subscriptions.map((channel) => [channel.id, channel.title])))
const loading = ref(false)
const more = ref(true)
const loadError = ref('')
const actionError = ref('')
const notice = ref('')
const busy = ref('')
const pending = ref<string[]>([])
const consentUrl = ref('')
const cancelConsent = shallowRef<(() => void) | null>(null)
const sentinel = ref<HTMLElement>()
const player = useTemplateRef('player')
const mobilePlayerKey = 'not-enough-time:videos:mobile-player'
const mobileLayout = ref(false)
const useExternalPlayer = ref(true)

function toggleMobilePlayer() {
  useExternalPlayer.value = !useExternalPlayer.value
  try {
    localStorage.setItem(mobilePlayerKey, useExternalPlayer.value ? 'youtube' : 'here')
  } catch { /* La elección sigue activa para esta visita. */ }
}

let cache = memoryCatalogCache()
let cursor: CatalogCursor | undefined
let next: string | null = null
let epoch = 0
let voter: ReturnType<typeof createYouTubeActions> | undefined
let observer: IntersectionObserver | undefined
let resetRequired = false
const removedIds = new Set<string>()
const { entries: undoVideos, add: offerUndo, dismiss: dismissUndo, clear: clearUndos } =
  useTimedUndo<{ video: CatalogVideo, previous: HiddenReason | null }>()

async function undoDiscard(video: CatalogVideo, previous: HiddenReason | null) {
  if (busy.value || !accountId.value) return
  const generation = epoch
  busy.value = video.id
  actionError.value = ''
  try {
    await undoVideoDiscard(video.id, previous)
    if (epoch !== generation) return
    removedIds.delete(video.id)
    if (!cards.value.some((card) => card.id === video.id)) {
      cards.value = [...cards.value, video].sort(compareCatalogVideos)
    }
    dismissUndo(video.id)
    notice.value = `«${video.title}» recuperado.`
  } catch (cause) {
    if (epoch === generation) actionError.value = cause instanceof Error ? cause.message : 'No se pudo recuperar el vídeo. Vuelve a intentarlo.'
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

function pendingKey(owner: string) {
  return 'not-enough-time:pending-watch-later:' + owner
}
function savePending(owner: string, ids: string[]) {
  pending.value = ids
  if (ids.length) sessionStorage.setItem(pendingKey(owner), JSON.stringify(ids))
  else sessionStorage.removeItem(pendingKey(owner))
}

function restart() {
  epoch++
  cursor = undefined
  next = null
  resetRequired = false
  cache = memoryCatalogCache()
  cards.value = []
  more.value = true
  loading.value = false
  loadError.value = ''
  if (accountId.value && connected.value) void load()
}

async function load() {
  const owner = accountId.value
  if (!owner || loading.value || !more.value || player.value?.isOpen) return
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
      const client = import.meta.dev && mockMode
        ? (await import('~/lib/youtubeMock')).createMockYouTubeClient()
        : createYouTubeApiClient({ getAccessToken: auth.getAccessToken })
      const ids = [...channels.value.keys()].filter((id) => includesCategory(channelRule(id), 'long'))
      const reasons = new Map([...hiddenVideoIds.value].map((id) => [id, hiddenReason(owner, id)]))
      const result = await videoCatalogPage(client, cache, ids, reasons, cursor)
      if (epoch !== generation) return
      batch = result.videos
      cursor = result.cursor ?? undefined
      more.value = Boolean(cursor)
    }
    const seen = new Set([...cards.value.map((video) => video.id), ...pending.value, ...removedIds])
    cards.value = [...cards.value, ...batch.filter((video) => !seen.has(video.id))]
  } catch (cause) {
    if (epoch !== generation) return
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
  if (sentinel.value && more.value && !loadError.value && !player.value?.isOpen) observer?.observe(sentinel.value)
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

async function removeFromWatchLater(owner: string, id: string) {
  if (import.meta.dev && mockMode) {
    const { changeMockPlaylist } = await import('~/lib/youtubeMock')
    changeMockPlaylist('watch later - propia', id, false)
  } else await youtubeActions().removeFromWatchLater(owner, id)
}

async function hideOrSave(video: CatalogVideo, playlist?: VideoPlaylist) {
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
    if (removing) await invalidateCatalogLists?.()
    else previous = await setVideoHidden(video.id, true, Boolean(playlist))
    if (epoch !== generation) return

    if (playlist === 'watch later - propia' && !(removing && video.watchLaterOnly)) {
      cards.value = cards.value.map((card) => card.id === video.id ? { ...card, inWatchLater: !removing } : card)
    } else {
      removeCard(video.id)
    }
    if (!playlist && previous !== 'discard') {
      offerUndo(video.id, { video, previous })
    }
    if (removing) notice.value = `«${video.title}» retirado de «${playlist}».`
    else if (playlist) notice.value = `«${video.title}» guardado en «${playlist}».`
    await nextTick()
    observeEnd()
  } catch (cause) {
    if (epoch === generation) {
      actionError.value = playlistChanged
        ? `YouTube ha actualizado «${playlist}», pero no se pudo guardar el cambio en la aplicación. Vuelve a intentarlo.`
        : cause instanceof Error ? cause.message : 'No se pudo guardar el cambio. Vuelve a intentarlo.'
    }
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

async function vote(id: string) {
  const owner = accountId.value
  if (!owner || busy.value) return
  const generation = epoch
  busy.value = id
  actionError.value = ''
  notice.value = ''
  const actions = youtubeActions()
  let liked = pending.value.includes(id)
  try {
    if (!liked) {
      if (!mockMode) await actions.setLiked(owner, id, true)
      if (epoch !== generation) return
      liked = true
      savePending(owner, [...pending.value, id])
      removeCard(id)
    }
    await removeFromWatchLater(owner, id)
    if (epoch !== generation) return
    await setCachedVideoLike(owner, id, new Date().toISOString())
    if (epoch !== generation) return
    cache.invalidateLists()
    cache.set('info:' + id, null)
    savePending(owner, pending.value.filter((item) => item !== id))
    notice.value = 'Me gusta guardado. Vídeo retirado del mosaico.'
    await nextTick()
    observeEnd()
  } catch (cause) {
    if (epoch === generation) actionError.value = liked
      ? 'El «Me gusta» está guardado. Queda por completar la retirada o actualizar la caché.'
      : cause instanceof Error ? cause.message : 'No se pudo registrar el «Me gusta».'
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

watch(() => startupState.value === 'ready' && connected.value ? accountId.value : null, (owner) => {
  voter?.close()
  voter = undefined
  void player.value?.close()
  actionError.value = ''
  notice.value = ''
  busy.value = ''
  removedIds.clear()
  clearUndos()
  pending.value = owner && import.meta.client ? JSON.parse(sessionStorage.getItem(pendingKey(owner)) ?? '[]') : []
  restart()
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
  try {
    useExternalPlayer.value = localStorage.getItem(mobilePlayerKey) !== 'here'
  } catch { /* YouTube es el destino inicial si el almacenamiento no está disponible. */ }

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
    <div v-if="mobileLayout && connected" class="mb-4">
      <button
        type="button" class="min-h-11 rounded-md border border-slate-300 px-4 font-semibold"
        aria-describedby="mobile-player-hint" @click="toggleMobilePlayer"
      >
        {{ useExternalPlayer ? 'Abrir en YouTube' : 'Abrir aquí' }}
      </button>
      <span id="mobile-player-hint" class="sr-only">Destino actual de los vídeos. Pulsa para cambiarlo.</span>
    </div>
    <header class="mb-6 flex items-center justify-between gap-3 border-b border-slate-200 pb-5">
      <div class="flex min-w-0 items-center gap-2 sm:gap-4">
        <AppLogo />
        <h1 class="text-2xl font-bold tracking-tight min-[360px]:text-3xl">
          Mis vídeos<span :class="{ 'portrait:hidden': mobileLayout }"> - </span><span :class="{ 'portrait:block': mobileLayout }">sin algoritmos</span>
        </h1>
      </div>
      <NuxtLink
        to="/" aria-label="Volver al panel"
        class="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 font-semibold"
        :class="mobileLayout ? 'size-11 rounded-md border border-slate-300 hover:bg-slate-100' : 'underline'"
      >
        <ArrowLeft aria-hidden="true" class="size-4" />
        <span v-if="!mobileLayout">Volver al panel</span>
      </NuxtLink>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnectAccount"
    />
    <template v-else>
      <p v-if="actionError" role="alert" class="sticky top-2 z-10 rounded-md border bg-white p-3 text-red-800">{{ actionError }}</p>
      <p role="status" class="sr-only">{{ notice }}</p>
      <div aria-live="polite" class="sticky top-2 z-10 max-h-[40dvh] overflow-y-auto">
        <div v-for="[id, { video, previous }] in undoVideos" :key="id" class="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2 text-sm">
          <span>Ocultado · {{ video.title }}</span>
          <button type="button" class="min-h-10 font-semibold underline" :disabled="Boolean(busy)" @click="undoDiscard(video, previous)">
            Deshacer
          </button>
        </div>
      </div>
      <button v-for="id in pending" v-show="!busy" :key="id" class="min-h-11 underline" type="button" @click="vote(id)">
        Completar retirada de «watch later - propia» · {{ id }}
      </button>
      <div v-if="cancelConsent" class="sticky top-2 z-10 flex flex-wrap gap-4 rounded-md border bg-white p-3 shadow">
        <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="underline">Abrir autorización de Google</a>
        <button type="button" class="underline" @click="cancelConsent()">Cancelar autorización</button>
      </div>
      <ul class="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <li v-for="video in cards" :key="video.id" class="min-w-0">
          <VideoCatalogCardHeader
            :video="video" :channel="video.channelTitle || channels.get(video.channelId)"
            :open-in-youtube="mobileLayout && useExternalPlayer" @play="player?.open(video, $event)"
          />
          <div class="video-actions grid grid-cols-2 text-sm font-normal">
            <button type="button" class="text-slate-700" :disabled="Boolean(busy)" @click="hideOrSave(video)">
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
      <div ref="sentinel" class="my-6 text-center">
        <p v-if="loadError" role="alert">{{ loadError }}</p>
        <p v-if="loading" role="status">Cargando vídeos…</p>
        <button v-else-if="more" type="button" class="min-h-11 rounded border px-4 font-semibold" @click="load">
          {{ loadError ? 'Reintentar' : 'Cargar más vídeos' }}
        </button>
        <p v-else-if="!cards.length" role="status">No hay vídeos pendientes.</p>
      </div>
      <a href="https://www.youtube.com/" class="text-sm underline">YouTube</a>
    </template>
    <VideoPlayerDialog ref="player" @closed="observeEnd" />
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
