<script setup lang="ts">
import { ArrowLeft, ThumbsUp, X } from '@lucide/vue'
import { includesCategory } from '~/lib/contentRules'
import { hiddenReason } from '~/lib/hiddenVideos'
import { formatDuration } from '~/lib/watchload'
import { createYouTubeApiClient, YouTubeApiError } from '~/lib/youtubeApi'
import type { PublishedVideo } from '~/lib/youtubeTypes'
import { createYouTubeActions } from '~/lib/youtubeVote'
import { memoryCatalogCache, videoCatalogPage, type CatalogCursor } from '~/lib/videoCatalog'

useSeoMeta({ title: 'Mis vídeos · Not Enough Time' })
const { startupState, accountId, auth, personal, mockMode, catalogPage, channelRule, hiddenVideoIds, syncState,
  error, refresh, voteClientId, requestVoteToken, setCachedVideoLike, disconnectAccount } = useYoutubeWatchload(true, true)
const cards = shallowRef<PublishedVideo[]>([])
const connected = computed(() => mockMode || auth.status.value === 'connected')
const channels = computed(() => new Map(syncState.value?.snapshot?.subscriptions.map((channel) => [channel.id, channel.title])))
const loading = ref(false)
const more = ref(true)
const loadError = ref('')
const voteError = ref('')
const notice = ref('')
const busy = ref('')
const pending = ref<string[]>([])
const consentUrl = ref('')
const cancelConsent = shallowRef<(() => void) | null>(null)
const sentinel = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const screen = ref<HTMLElement>()
const selected = shallowRef<PublishedVideo>()
const dates = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })
let cache = memoryCatalogCache()
let cursor: CatalogCursor | undefined
let next: string | null = null
let epoch = 0
let voter: ReturnType<typeof createYouTubeActions> | undefined
let observer: IntersectionObserver | undefined
let enteredFullscreen = false
let closing = false
let opener: HTMLElement | null = null
let offset = 0
let resetRequired = false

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
  if (!owner || loading.value || !more.value || selected.value) return
  if (resetRequired) return restart()
  const generation = epoch
  loading.value = true
  loadError.value = ''
  try {
    let batch: PublishedVideo[]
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
    const seen = new Set([...cards.value.map((video) => video.id), ...pending.value])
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
  if (sentinel.value && more.value && !loadError.value && !selected.value) observer?.observe(sentinel.value)
}

function openPlayer(video: PublishedVideo, event: MouseEvent) {
  if (!screen.value || !dialog.value) return
  selected.value = video
  opener = event.currentTarget as HTMLElement
  offset = window.scrollY
  dialog.value.showModal()
  void screen.value.requestFullscreen?.().catch(() => {})
}

async function closePlayer() {
  if (!selected.value || closing) return
  closing = true
  if (document.fullscreenElement && screen.value?.contains(document.fullscreenElement)) {
    await document.exitFullscreen().catch(() => {})
  }
  dialog.value?.close()
  selected.value = undefined
  enteredFullscreen = false
  await nextTick()
  opener?.focus({ preventScroll: true })
  window.scrollTo({ top: offset, behavior: 'instant' })
  closing = false
  observeEnd()
}

function fullscreenChanged() {
  if (document.fullscreenElement) enteredFullscreen = true
  else if (enteredFullscreen) closePlayer()
}

async function vote(id: string) {
  const owner = accountId.value
  if (!owner || busy.value) return
  const generation = epoch
  busy.value = id
  voteError.value = ''
  notice.value = ''
  const request = requestVoteToken && ((signal: AbortSignal) => requestVoteToken(signal, (url) => {
    consentUrl.value = url
  }))
  voter ??= createYouTubeActions(voteClientId.value, request, (cancel) => {
    cancelConsent.value = cancel
    consentUrl.value = ''
  })
  const actions = voter
  let liked = pending.value.includes(id)
  try {
    if (!liked) {
      if (!mockMode) await actions.setLiked(owner, id, true)
      if (epoch !== generation) return
      liked = true
      savePending(owner, [...pending.value, id])
      cards.value = cards.value.filter((video) => video.id !== id)
    }
    if (import.meta.dev && mockMode) {
      const { changeMockPlaylist } = await import('~/lib/youtubeMock')
      changeMockPlaylist('watch later - propia', id, false)
    } else await actions.removeFromWatchLater(owner, id)
    if (epoch !== generation) return
    await setCachedVideoLike(owner, id, new Date().toISOString())
    if (epoch !== generation) return
    cache.set('info:' + id, null)
    savePending(owner, pending.value.filter((item) => item !== id))
    notice.value = 'Me gusta guardado. Vídeo retirado del mosaico.'
    await nextTick()
    observeEnd()
  } catch (cause) {
    if (epoch === generation) voteError.value = liked
      ? 'El «Me gusta» está guardado. Queda por completar la retirada o actualizar la caché.'
      : cause instanceof Error ? cause.message : 'No se pudo registrar el «Me gusta».'
  } finally {
    if (epoch === generation) busy.value = ''
  }
}

watch(() => startupState.value === 'ready' && connected.value ? accountId.value : null, (owner) => {
  voter?.close()
  voter = undefined
  closePlayer()
  voteError.value = ''
  notice.value = ''
  busy.value = ''
  pending.value = owner && import.meta.client ? JSON.parse(sessionStorage.getItem(pendingKey(owner)) ?? '[]') : []
  restart()
}, { immediate: true })
watch(sentinel, observeEnd)
onMounted(() => {
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void load()
    }, { rootMargin: '350px' })
    observeEnd()
  }
  document.addEventListener('fullscreenchange', fullscreenChanged)
})
onScopeDispose(() => {
  epoch++
  observer?.disconnect()
  voter?.close()
  if (import.meta.client) document.removeEventListener('fullscreenchange', fullscreenChanged)
})
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refresh" />
  <main v-else class="mx-auto max-w-7xl px-4 py-6 text-slate-800 sm:px-6">
    <header class="mb-6 flex flex-wrap items-center justify-between gap-4">
      <h1 class="text-3xl font-bold tracking-tight">Mis vídeos</h1>
      <NuxtLink to="/" class="inline-flex min-h-11 items-center gap-2 font-semibold underline">
        <ArrowLeft aria-hidden="true" class="size-4" /> Volver al panel
      </NuxtLink>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnectAccount"
    />
    <template v-else>
      <p v-if="voteError" role="alert">{{ voteError }}</p>
      <p role="status" class="sr-only">{{ notice }}</p>
      <button v-for="id in pending" v-show="!busy" :key="id" class="min-h-11 underline" type="button" @click="vote(id)">
        Completar retirada de «watch later - propia» · {{ id }}
      </button>
      <div v-if="cancelConsent" class="sticky top-2 z-10 flex flex-wrap gap-4 rounded-md border bg-white p-3 shadow">
        <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="underline">Abrir autorización de Google</a>
        <button type="button" class="underline" @click="cancelConsent()">Cancelar autorización</button>
      </div>
      <ul class="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <li v-for="video in cards" :key="video.id" class="min-w-0">
          <button type="button" class="group block w-full text-left" :aria-label="'Reproducir ' + video.title" @click="openPlayer(video, $event)">
            <span class="relative block overflow-hidden rounded-lg bg-slate-200">
              <img :src="video.thumbnailUrl" alt="" loading="lazy" width="480" height="270" class="aspect-video h-auto w-full object-cover">
              <span class="absolute bottom-1.5 right-1.5 rounded bg-black/90 px-1.5 py-0.5 text-xs font-semibold text-white">{{ formatDuration(video.durationSeconds) }}</span>
            </span>
            <span class="mt-2 block font-semibold leading-snug group-hover:underline">{{ video.title }}</span>
          </button>
          <div class="mt-1 flex items-center justify-between gap-2">
            <p class="text-sm text-slate-600">
              <span v-if="video.channelTitle || channels.get(video.channelId)">{{ video.channelTitle || channels.get(video.channelId) }} · </span>
              <time :datetime="video.publishedAt">{{ dates.format(new Date(video.publishedAt)) }}</time>
            </p>
            <button type="button" class="inline-flex min-h-11 shrink-0 items-center gap-1 rounded px-2 text-sm font-semibold hover:bg-slate-100" :disabled="Boolean(busy)" :aria-label="'Me gusta · ' + video.title" @click="vote(video.id)">
              <ThumbsUp aria-hidden="true" class="size-4" /> Me gusta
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
    <dialog ref="dialog" class="video-dialog" :aria-label="selected?.title || 'Reproductor de YouTube'" @cancel.prevent="closePlayer">
      <div ref="screen" class="flex h-full flex-col bg-black text-white">
        <header class="flex items-center justify-between gap-3 px-4">
          <span class="truncate font-semibold">{{ selected?.title }}</span>
          <button type="button" autofocus class="inline-flex min-h-11 items-center gap-1 px-2" @click="closePlayer">
            <X class="size-5" aria-hidden="true" /> Cerrar
          </button>
        </header>
        <VerticalPlayer v-if="selected" :video="selected" :start="0" autoplay mosaic class="flex-1" @ended="closePlayer" />
        <a v-if="selected" :href="selected.url" target="_blank" rel="noopener noreferrer" class="self-end px-4 py-2 text-sm underline">Abrir en YouTube</a>
      </div>
    </dialog>
  </main>
</template>

<style scoped>
.video-dialog {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: black;
}
</style>
