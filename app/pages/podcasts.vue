<script setup lang="ts">
import { ArrowLeft, RefreshCw } from '@lucide/vue'
import { podcastMovePositions, type PodcastDestination, type PodcastEntry, type PodcastPlaylist } from '~/lib/podcasts'
import { YouTubeApiError } from '~/lib/youtubeApi'
import { createYouTubeActions } from '~/lib/youtubeVote'

useSeoMeta({ title: 'Mis podcasts · Not Enough Time' })

const { startupState, accountId, auth, personal, mockMode, podcastPlaylist, error, refresh, voteClientId,
  requestVoteToken, disconnectAccount } = useYoutubeWatchload(true, true)
const connected = computed(() => mockMode || auth.status.value === 'connected')
const owner = computed(() => startupState.value === 'ready' && connected.value ? accountId.value : null)
const playlist = shallowRef<PodcastPlaylist | null>()
const player = useTemplateRef('player')
const playingId = ref<string>()
const loading = ref(false)
const busy = ref(false)
const loadError = ref('')
const actionError = ref('')
const notice = ref('')
const consentUrl = ref('')
const cancelConsent = shallowRef<(() => void) | null>(null)
let reads: AbortController | undefined
let actions: ReturnType<typeof createYouTubeActions> | undefined
let session = 0
let announceTimer: ReturnType<typeof setTimeout> | undefined

function announce(message: string, delay = 0) {
  clearTimeout(announceTimer)
  notice.value = ''
  if (delay) {
    announceTimer = setTimeout(() => {
      notice.value = message
    }, delay)
  } else {
    notice.value = message
  }
}

async function load() {
  if (!owner.value || loading.value || busy.value) return
  const controller = new AbortController()
  reads = controller
  loading.value = true
  loadError.value = ''
  actionError.value = ''
  try {
    const result = await podcastPlaylist({ signal: controller.signal })
    if (!controller.signal.aborted) playlist.value = result
  } catch (cause) {
    if (!controller.signal.aborted) {
      const requestError = cause as { data?: { data?: { message?: string } } }
      loadError.value = requestError?.data?.data?.message ?? (cause instanceof Error ? cause.message : 'No se pudo cargar la lista «Podcasts».')
    }
  } finally {
    if (!controller.signal.aborted) loading.value = false
  }
}

function youtubeActions() {
  const request = requestVoteToken && ((signal: AbortSignal) => requestVoteToken(signal, (url) => {
    consentUrl.value = url
  }))
  actions ??= createYouTubeActions(voteClientId.value, request, (cancel) => {
    cancelConsent.value = cancel
    consentUrl.value = ''
  })
  return actions
}

async function move(id: string, destination: PodcastDestination) {
  if (!owner.value || !playlist.value || busy.value || loading.value) return
  const previous = playlist.value
  const { entries, id: playlistId } = previous
  const { from, to } = podcastMovePositions(entries, id, destination)
  if (from === to) return
  const generation = session
  const ownerId = owner.value
  const entry = entries[from]!
  busy.value = true
  actionError.value = ''
  announce('')
  const reordered = entries.toSpliced(from, 1)
  reordered.splice(to, 0, entry)
  playlist.value = { ...previous, entries: reordered }
  try {
    const result = import.meta.dev && mockMode
      ? await (await import('~/lib/youtubeMock')).createMockYouTubeClient().movePodcast(playlistId, id, destination)
      : await youtubeActions().movePodcast(ownerId, playlistId, id, destination)
    if (session !== generation) return
    playlist.value = result
    const position = result.entries.findIndex((item) => item.id === id)
    if (position >= 0) announce(`«${entry.title}» está en el puesto ${position + 1}.`, 500)
  } catch (cause) {
    if (session !== generation) return
    playlist.value = previous
    actionError.value = cause instanceof YouTubeApiError && cause.reason === 'manualSortRequired'
      ? 'Elige el orden manual en la lista «Podcasts» de YouTube para poder mover episodios.'
      : cause instanceof Error ? cause.message : 'No se pudo guardar el orden en YouTube.'
  } finally {
    if (session === generation) busy.value = false
  }
}

function play(entry: PodcastEntry, event: MouseEvent) {
  if (!entry.video || busy.value || loading.value || !player.value) return
  actionError.value = ''
  playingId.value = entry.id
  player.value.open(entry.video, event)
}

function movePlayingToFirst() {
  if (playingId.value) void move(playingId.value, 'first')
}

function reset() {
  session++
  reads?.abort()
  actions?.close()
  actions = undefined
  playlist.value = undefined
  loading.value = false
  busy.value = false
  loadError.value = ''
  actionError.value = ''
  announce('')
  consentUrl.value = ''
  cancelConsent.value = null
  playingId.value = undefined
  void player.value?.close()
}

watch(owner, () => {
  reset()
  void load()
}, { immediate: true })

onScopeDispose(() => {
  session++
  reads?.abort()
  actions?.close()
  clearTimeout(announceTimer)
})
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refresh" />
  <main v-else class="mx-auto max-w-4xl px-4 py-6 text-slate-800 sm:px-6">
    <header class="mb-6 flex items-center justify-between gap-3 border-b border-slate-200 pb-5">
      <div class="flex min-w-0 items-center gap-3">
        <AppLogo />
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">Mis podcasts</h1>
      </div>
      <NuxtLink to="/" aria-label="Volver al panel" class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-slate-300 px-2 font-semibold hover:bg-slate-100 sm:px-3">
        <ArrowLeft class="size-4" aria-hidden="true" /><span class="hidden sm:inline">Volver al panel</span>
      </NuxtLink>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnectAccount"
    />
    <template v-else>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-x-4">
        <a v-if="playlist" :href="`https://www.youtube.com/playlist?list=${encodeURIComponent(playlist.id)}`" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center text-sm font-semibold underline">Ver lista en YouTube</a>
        <button type="button" class="ml-auto inline-flex min-h-11 items-center gap-2 rounded px-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50" :disabled="loading || busy" @click="load">
          <RefreshCw class="size-4" aria-hidden="true" /> Actualizar lista
        </button>
      </div>
      <p v-if="loading" role="status" class="mb-3">Cargando episodios…</p>
      <p v-if="loadError" role="alert" class="mb-3 text-red-800">{{ loadError }}</p>
      <template v-if="!playingId">
        <p v-if="actionError" role="alert" class="mb-3 text-red-800">{{ actionError }}</p>
        <p v-if="busy" role="status" class="mb-3">Guardando el orden en YouTube…</p>
        <div v-if="cancelConsent" class="mb-3 flex flex-wrap gap-4 rounded-md border bg-white px-3 text-sm">
          <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center underline">Abrir autorización de Google</a>
          <button type="button" class="min-h-11 underline" @click="cancelConsent()">Cancelar autorización</button>
        </div>
      </template>
      <p role="status" class="sr-only">{{ notice }}</p>
      <PodcastPlaylistList v-if="playlist?.entries.length" :entries="playlist.entries" :busy="busy || loading" @move="move" @play="play" @announce="announce" />
      <p v-else-if="playlist && !loading">La lista «Podcasts» está vacía.</p>
      <p v-else-if="playlist === null && !loading && !loadError">No se encontró una lista llamada «Podcasts» en tu cuenta de YouTube.</p>
      <VideoPlayerDialog ref="player" @started="movePlayingToFirst" @closed="playingId = undefined">
        <template #footer>
          <div v-if="busy || actionError" class="flex flex-wrap items-center gap-x-4 bg-slate-950 px-4 text-sm text-white">
            <p v-if="busy" role="status" class="py-2">Guardando el orden en YouTube…</p>
            <p v-if="actionError" role="alert" class="py-2">{{ actionError }}</p>
            <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center underline">Abrir autorización de Google</a>
            <button v-if="cancelConsent" type="button" class="min-h-11 underline" @click="cancelConsent()">Cancelar autorización</button>
            <button v-if="actionError" type="button" class="min-h-11 underline" @click="movePlayingToFirst">Mover al primero</button>
          </div>
        </template>
      </VideoPlayerDialog>
    </template>
  </main>
</template>
