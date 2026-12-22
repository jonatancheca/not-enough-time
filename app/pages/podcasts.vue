<script setup lang="ts">
import { lastPlayed } from '~/lib/playbackPositions'
import { RefreshCw } from '@lucide/vue'
import { podcastMovePositions, type PodcastDestination, type PodcastEntry, type PodcastPlaylist } from '~/lib/podcasts'
import { deferPersonalIntent, PersonalAccessExpired, resumePersonalIntents } from '~/lib/personalAccess'
import { YouTubeApiError } from '~/lib/youtubeApi'
import { createYouTubeActions } from '~/lib/youtubeVote'

useSeoMeta({ title: 'Mis podcasts · Not Enough Time' })

const { startupState, accountId, auth, personal, mockMode, podcastPlaylist, invalidateCatalogLists, error, refresh, voteClientId,
  requestVoteToken, disconnectAccount, readPositions, writePosition } = useYoutubeWatchload(true, true)
const connected = computed(() => mockMode || auth.status.value === 'connected')
const owner = computed(() => startupState.value === 'ready' && connected.value ? accountId.value : null)
const { positions, history, playback, positionError } = usePlaybackPositions(owner, readPositions, writePosition)
const playlist = shallowRef<PodcastPlaylist | null>()
const visibleEntries = computed(() => playlist.value?.entries.filter((entry) => entry.likedByMe !== true) ?? [])
const resume = computed(() => lastPlayed(visibleEntries.value, history.value, (entry) => entry.video?.id))
const player = useTemplateRef('player')
const heading = useTemplateRef('heading')
const removeDialog = useTemplateRef('removeDialog')
const removeTitleId = useId()
const removeDescriptionId = useId()
const pendingRemoval = shallowRef<{ entry: PodcastEntry, trigger: HTMLElement }>()
const useExternalPlayer = ref(false)
const playingId = ref<string>()
const loading = ref(false)
const operation = ref<'move' | 'remove'>()
const busy = computed(() => Boolean(operation.value))
const busyMessage = computed(() => operation.value === 'remove' ? 'Retirando el episodio de YouTube…' : 'Guardando el orden en YouTube…')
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
  if (!entries.some((entry) => entry.id === id)) return
  const { from, to } = podcastMovePositions(entries, id, destination)
  if (from === to) return
  const generation = session
  const ownerId = owner.value
  const entry = entries[from]!
  operation.value = 'move'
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
    if (cause instanceof PersonalAccessExpired) {
      deferPersonalIntent(cause, 'podcasts-action', { kind: 'move', id, destination })
      return
    }
    actionError.value = cause instanceof YouTubeApiError && cause.reason === 'manualSortRequired'
      ? 'Elige el orden manual en la lista «Podcasts» de YouTube para poder mover episodios.'
      : cause instanceof Error ? cause.message : 'No se pudo guardar el orden en YouTube.'
  } finally {
    if (session === generation) operation.value = undefined
  }
}

async function askToRemove(entry: PodcastEntry, trigger: HTMLElement) {
  if (!owner.value || busy.value || loading.value || pendingRemoval.value || !removeDialog.value) return
  pendingRemoval.value = { entry, trigger }
  await nextTick()
  if (pendingRemoval.value?.entry === entry) removeDialog.value?.showModal()
}

async function finishRemoval() {
  const removal = pendingRemoval.value
  pendingRemoval.value = undefined
  const dialog = removeDialog.value
  if (!dialog) return
  const confirmed = dialog.returnValue === 'remove'
  dialog.returnValue = ''
  if (confirmed && removal) await remove(removal.entry, removal.trigger)
}

async function remove(entry: PodcastEntry, trigger?: HTMLElement) {
  const ownerId = owner.value
  const previous = playlist.value
  if (!ownerId || !previous || busy.value || loading.value) return
  const generation = session
  operation.value = 'remove'
  actionError.value = ''
  announce('')
  try {
    if (import.meta.dev && mockMode) {
      await (await import('~/lib/youtubeMock')).createMockYouTubeClient().removePodcast(entry.id)
    } else {
      await youtubeActions().removePodcast(ownerId, entry.id)
    }
    if (session !== generation) return
    if (document.activeElement === trigger || document.activeElement === document.body) {
      heading.value?.focus()
    }
    playlist.value = { ...previous, entries: previous.entries.filter(({ id }) => id !== entry.id) }
    announce(`«${entry.title}» se retiró de la lista «Podcasts».`)
    await invalidateCatalogLists?.()
  } catch (cause) {
    if (session !== generation) return
    if (cause instanceof PersonalAccessExpired) {
      if (playlist.value === previous) deferPersonalIntent(cause, 'podcasts-action', { kind: 'remove', id: entry.id })
      return
    }
    actionError.value = playlist.value === previous
      ? cause instanceof Error ? cause.message : 'No se pudo retirar el episodio de YouTube.'
      : 'Se retiró el episodio, pero no se pudo actualizar «Mis vídeos».'
  } finally {
    if (session === generation) operation.value = undefined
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
  operation.value = undefined
  pendingRemoval.value = undefined
  removeDialog.value?.close()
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

watch(() => personal && Boolean(playlist.value) && !loading.value, (available) => {
  if (available) {
    void resumePersonalIntents('podcasts-action', async (
      intent: { kind: 'remove', id: string } | { kind: 'move', id: string, destination: PodcastDestination }
    ) => {
      if (intent.kind === 'move') await move(intent.id, intent.destination)
      else {
        const entry = playlist.value?.entries.find(({ id }) => id === intent.id)
        if (entry) await remove(entry)
      }
    })
  }
})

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
    <header class="mb-6 flex flex-wrap items-center gap-x-3 gap-y-4 border-b border-slate-200 pb-5">
      <div class="flex min-w-0 flex-1 items-center gap-3">
        <AppLogo />
        <h1 ref="heading" tabindex="-1" class="text-2xl font-bold tracking-tight sm:text-3xl">Mis podcasts</h1>
      </div>
      <BackToDashboardLink />
      <div v-if="connected" class="flex shrink-0 basis-full items-center gap-2 lg:basis-auto lg:gap-3">
        <YouTubePlaybackToggle v-show="Boolean(playlist)" v-model="useExternalPlayer" storage-key="podcasts:player" />
        <button
          type="button" aria-label="Actualizar lista" title="Actualizar lista"
          :class="{ 'ml-auto': !resume }" class="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 whitespace-nowrap rounded px-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 lg:ml-0"
          :disabled="loading || busy" @click="load"
        >
          <RefreshCw class="size-4" aria-hidden="true" /> <span class="hidden min-[440px]:inline">Actualizar lista</span>
        </button>
        <ResumeThumbnail
          v-if="resume?.video" :video="resume.video" :seconds="positions[resume.video.id]!" :external="useExternalPlayer"
          :disabled="loading || busy" @play="play(resume, $event)"
        />
      </div>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize" @disconnect="disconnectAccount"
    />
    <template v-else>
      <p v-if="loading" role="status" class="mb-3">Cargando episodios…</p>
      <p v-if="positionError" role="status" class="mb-3 text-red-800">{{ positionError }}</p>
      <p v-if="loadError" role="alert" class="mb-3 text-red-800">{{ loadError }}</p>
      <template v-if="!playingId">
        <p v-if="actionError" role="alert" class="mb-3 text-red-800">{{ actionError }}</p>
        <p v-if="busy" role="status" class="mb-3">{{ busyMessage }}</p>
        <div v-if="cancelConsent && (!personal || consentUrl)" class="mb-3 flex flex-wrap gap-4 rounded-md border bg-white px-3 text-sm">
          <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center underline">Abrir autorización de Google</a>
          <button type="button" class="min-h-11 underline" @click="cancelConsent()">Cancelar autorización</button>
        </div>
      </template>
      <p role="status" class="sr-only">{{ notice }}</p>
      <PodcastPlaylistList v-if="visibleEntries.length" :entries="visibleEntries" :positions="positions" :busy="busy || loading" :open-in-you-tube="useExternalPlayer" @move="move" @play="play" @announce="announce" @remove="askToRemove" />
      <p v-else-if="playlist && !loading">{{ playlist.entries.length ? 'Todos los episodios tienen «Me gusta».' : 'La lista «Podcasts» está vacía.' }}</p>
      <p v-else-if="playlist === null && !loading && !loadError">No se encontró una lista llamada «Podcasts» en tu cuenta de YouTube.</p>
      <dialog ref="removeDialog" :aria-labelledby="removeTitleId" :aria-describedby="removeDescriptionId" class="m-auto w-[calc(100%-2rem)] max-w-sm rounded-lg border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/60" @close="finishRemoval">
        <h2 :id="removeTitleId" class="text-lg font-bold">¿Retirar episodio?</h2>
        <p :id="removeDescriptionId" class="mt-2 break-words">«{{ pendingRemoval?.entry.title }}» se quitará de la lista «Podcasts» de YouTube.</p>
        <form method="dialog" class="mt-4 flex flex-wrap justify-end gap-2">
          <button value="cancel" autofocus class="min-h-11 rounded px-3 font-semibold hover:bg-slate-100">Cancelar</button>
          <button value="remove" class="min-h-11 rounded bg-red-700 px-3 font-semibold text-white hover:bg-red-800">Retirar</button>
        </form>
      </dialog>
      <VideoPlayerDialog ref="player" :positions="positions" :playback="playback" @started="movePlayingToFirst" @closed="playingId = undefined">
        <template #footer>
          <div v-if="busy || actionError" class="flex flex-wrap items-center gap-x-4 bg-slate-950 px-4 text-sm text-white">
            <p v-if="busy" role="status" class="py-2">{{ busyMessage }}</p>
            <p v-if="actionError" role="alert" class="py-2">{{ actionError }}</p>
            <a v-if="consentUrl" :href="consentUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center underline">Abrir autorización de Google</a>
            <button v-if="cancelConsent && (!personal || consentUrl)" type="button" class="min-h-11 underline" @click="cancelConsent()">Cancelar autorización</button>
            <button v-if="actionError" type="button" class="min-h-11 underline" @click="movePlayingToFirst">Mover al primero</button>
          </div>
        </template>
      </VideoPlayerDialog>
    </template>
  </main>
</template>
