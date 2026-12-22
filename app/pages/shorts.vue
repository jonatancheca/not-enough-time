<script setup lang="ts">
import { CalendarDays, ExternalLink, EyeOff, ListVideo, RefreshCw, RotateCcw, SkipBack, SkipForward, ThumbsUp, TvMinimalPlay, Users } from '@lucide/vue'
import { includesCategory, onlyShorts } from '~/lib/contentRules'
import { deferPersonalIntent, PersonalAccessExpired, resumePersonalIntents } from '~/lib/personalAccess'
import { formatInteger } from '~/lib/watchload'
import { createYouTubeActions } from '~/lib/youtubeVote'
import {
  cachedVerticalReference, currentShort, getVerticalVideos, laterPublication, latestLikedShort, manualShortMark, mergeVerticalProgress, pendingVerticals,
  type VerticalProgress
} from '~/lib/verticalQueue'
import { readVerticalProgress, verticalProgressKey } from '~/lib/verticalProgress'
import type { PublishedVideo } from '~/lib/youtubeTypes'
import type { ShortPublication } from '../../shared/personal'

useSeoMeta({ title: 'Mis Shorts · Not Enough Time' })
const { startupState, auth, accountId, syncState, failedChannelIds, refreshing, error, mockMode, refresh, disconnectAccount, setCachedVideoLike, personal, profile, saveProgress, resetProgress, voteClientId, requestVoteToken, channelRule, updateRule, hiddenVideoIds } = useYoutubeWatchload(true)
const connected = computed(() => mockMode || auth.status.value === 'connected')
const snapshot = computed(() => syncState.value?.snapshot)
const progress = shallowRef<VerticalProgress | null>(null)
// A vote takes effect once playback advances past it, or when the queue is reopened.
const entryReference = shallowRef<ShortPublication | null>()
const referenceError = ref('')
const stage = ref<HTMLElement | null>(null)
const emptyQueue = ref<HTMLElement | null>(null)
const savingChannel = ref(false)
const channelError = ref('')
const storageFailed = ref(false)
const resetting = ref(false)
const resetError = ref('')
const history = ref<string[]>([])
const review = ref<number | null>(null)
const autoplay = ref(false)
const voteBusy = ref(false)
const voteError = ref('')
const cancelConsent = shallowRef<(() => void) | null>(null)
const voteConsentUrl = ref('')
const sessionVotes = ref(new Map<string, string | null>())
let voter: ReturnType<typeof createYouTubeActions> | undefined
let upgradingCache = false

watch([accountId, connected], ([id, available]) => {
  voter?.close()
  voter = undefined
  voteBusy.value = false
  voteError.value = ''
  sessionVotes.value.clear()
  progress.value = id && available ? (personal ? profile.value?.progress ?? null : readVerticalProgress(id)) : null
  channelError.value = ''
  storageFailed.value = false
  resetError.value = ''
  history.value = []
  review.value = null
  autoplay.value = false
  upgradingCache = false
  entryReference.value = undefined
  referenceError.value = ''
}, { immediate: true, flush: 'sync' })

const hiddenChannels = computed(() => (snapshot.value?.subscriptions ?? []).filter((item) => !includesCategory(channelRule(item.id), 'short')))
const hiddenIds = computed(() => new Set(hiddenChannels.value.map((item) => item.id)))
const availablePublications = computed(() => {
  const publications = snapshot.value?.videos ?? []
  const subscriptions = new Set(snapshot.value?.subscriptions.map((channel) => channel.id))
  const failed = new Set(failedChannelIds.value)
  return publications.filter((video) => subscriptions.has(video.channelId) && !hiddenIds.value.has(video.channelId)
    && !hiddenVideoIds.value.has(video.id)
    && (!failed.has(video.channelId) || video.orientation !== undefined || video.isVertical !== undefined))
})
const videos = computed(() => getVerticalVideos(availablePublications.value, new Date()).map((video) => {
  const likedAt = sessionVotes.value.get(video.id)
  return likedAt === undefined ? video : { ...video, likedByMe: likedAt !== null, verticalLikedAt: likedAt }
}))
const legacyCache = computed(() => availablePublications.value.some((video) => video.orientation === undefined && video.isVertical === undefined))
const publicationsReady = computed(() => connected.value && Boolean(accountId.value) && snapshot.value?.accountId === accountId.value
  && !legacyCache.value)
const cachedReference = computed(() => cachedVerticalReference(videos.value))
watch([legacyCache, publicationsReady, cachedReference, refreshing], ([old, available, reference, busy]) => {
  if (!connected.value || !snapshot.value) return
  if (old || (available && reference === undefined)) {
    if (!busy && !upgradingCache) {
      upgradingCache = true
      void refresh()
    } else if (!busy && available) {
      referenceError.value = 'No se pudieron consultar tus «Me gusta». Pulsa Actualizar para reintentar.'
    }
    return
  }
  const lostReference = entryReference.value && !videos.value.some((video) => video.id === entryReference.value?.id)
  if (available && videos.value.length && (entryReference.value === undefined || lostReference)) {
    entryReference.value = reference
    referenceError.value = ''
  }
}, { immediate: true })

async function refreshQueue() {
  const previous = laterPublication(manualShortMark(progress.value), entryReference.value ?? null)
  const votesBeforeRefresh = new Map(sessionVotes.value)
  await refresh()
  if (error.value && error.value.kind !== 'partial_channel') return
  for (const video of availablePublications.value) {
    if (votesBeforeRefresh.has(video.id) && votesBeforeRefresh.get(video.id) === sessionVotes.value.get(video.id)
      && video.likedByMe !== undefined && !failedChannelIds.value.includes(video.channelId)) {
      sessionVotes.value.delete(video.id)
    }
  }
  if (personal && profile.value?.progress) {
    const saved = profile.value.progress
    if (saved.resetId !== progress.value?.resetId) restoreProgress(saved)
    else progress.value = mergeVerticalProgress(progress.value, saved)
  }
  const reference = cachedReference.value
  if (reference === undefined) return
  if (laterPublication(manualShortMark(progress.value), reference)?.id !== previous?.id) {
    history.value = []
    review.value = null
  }
  entryReference.value = reference
  referenceError.value = ''
}

const playbackReference = computed(() => {
  if (entryReference.value !== undefined || !referenceError.value) return entryReference.value
  const saved = videos.value.find((video) => video.id === progress.value?.reference?.id)
  const known = laterPublication(saved ?? null, latestLikedShort(videos.value))
  return progress.value || known ? known : undefined
})
const ready = computed(() => publicationsReady.value && (!videos.value.length || playbackReference.value !== undefined))
const canReset = computed(() => publicationsReady.value && Boolean(cachedReference.value) && !resetting.value && !refreshing.value && !savingChannel.value && !voteBusy.value)
const pending = computed(() => ready.value ? pendingVerticals(videos.value, progress.value, playbackReference.value ?? null) : [])
const current = computed(() => {
  if (!ready.value) return undefined
  const previousId = review.value === null ? undefined : history.value[review.value]
  return videos.value.find((video) => video.id === previousId)
    ?? currentShort(pending.value, progress.value, playbackReference.value ?? null)
})
const channel = computed(() => snapshot.value?.subscriptions.find((item) => item.id === current.value?.channelId))
function hasLike(video: PublishedVideo) {
  return video.likedByMe ?? Boolean(video.verticalLikedAt)
}
const liked = computed(() => current.value && hasLike(current.value))
const historyPosition = computed(() => review.value ?? history.value.length)
const previousLiked = computed(() => {
  if (historyPosition.value > 0 || !current.value) return undefined
  const index = videos.value.indexOf(current.value)
  return videos.value.findLast((video, position) => position < index && hasLike(video))
})

watch([hiddenIds, hiddenVideoIds], () => {
  const visibleIds = new Set(videos.value.map((video) => video.id))
  const reviewed = review.value === null ? undefined : history.value.slice(review.value).find((id) => visibleIds.has(id))
  history.value = history.value.filter((id) => visibleIds.has(id))
  review.value = reviewed === undefined ? null : history.value.indexOf(reviewed)
})

async function hideChannel(channelId: string) {
  if (savingChannel.value || refreshing.value) return
  const name = channel.value?.title ?? channelId
  const question = onlyShorts(channelRule(channelId))
    ? `¿Excluir el canal «${name}»?`
    : `¿Dejar de ver Shorts de «${name}»?`
  if (!window.confirm(question)) return
  const owner = accountId.value
  savingChannel.value = true
  channelError.value = ''
  try {
    autoplay.value = true
    await updateRule(channelId, 'hideShorts', true)
    if (owner === accountId.value) {
      await nextTick()
      const target = stage.value ?? emptyQueue.value
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'start' })
    }
  } catch {
    if (!error.value) channelError.value = 'No se ha podido guardar la preferencia del canal. Vuelve a intentarlo.'
  } finally {
    savingChannel.value = false
  }
}

function storeProgress(next: VerticalProgress, interactive = false) {
  if (!accountId.value || !connected.value) return
  progress.value = mergeVerticalProgress(progress.value, { ...next, resetId: progress.value?.resetId })
  void saveProgress(progress.value, interactive).then(() => {
    storageFailed.value = false
  }, (cause) => {
    storageFailed.value = !(cause instanceof PersonalAccessExpired)
  })
}

function checkpoint(video: PublishedVideo, seconds: number, finished = false) {
  const reference = playbackReference.value ? { id: playbackReference.value.id } : null
  storeProgress({ id: video.id, publishedAt: video.publishedAt, seconds, finished, reference }, finished)
}

watch([() => current.value?.id, () => progress.value?.resetId], () => {
  voteError.value = ''
  const video = current.value
  if (video && review.value === null && progress.value?.id !== video.id) checkpoint(video, 0)
})

function savePosition(id: string, seconds: number, resetId?: string) {
  const video = current.value
  if (resetting.value || resetId !== progress.value?.resetId || review.value !== null || !video || video.id !== id || progress.value?.finished
    || progress.value?.seconds === seconds) return
  checkpoint(video, seconds)
}

function next() {
  const video = current.value
  if (!video) return
  autoplay.value = true
  if (review.value !== null) {
    if (progress.value) {
      const watchedThrough = laterPublication(manualShortMark(progress.value), { id: video.id, publishedAt: video.publishedAt })
      storeProgress({ ...progress.value, watchedThrough }, true)
    }
    review.value = review.value + 1 < history.value.length ? review.value + 1 : null
    return
  }
  history.value.push(video.id)
  checkpoint(video, 0, true)
}

function previous() {
  if (historyPosition.value > 0) {
    review.value = historyPosition.value - 1
  } else {
    const video = previousLiked.value
    if (!video) return
    history.value.unshift(video.id)
    review.value = 0
  }
  autoplay.value = false
}

function toggleLike() {
  const video = current.value
  if (video) return setLike(video.id, !hasLike(video))
}

async function setLike(id: string, liked: boolean) {
  const owner = accountId.value
  if (!owner || voteBusy.value || resetting.value || refreshing.value) return
  const request = requestVoteToken && ((signal: AbortSignal) => requestVoteToken(signal, (url) => {
    voteConsentUrl.value = url
  }))
  voter ??= createYouTubeActions(voteClientId.value, request, (cancel) => {
    voteConsentUrl.value = ''
    cancelConsent.value = cancel
  })
  const session = voter
  voteBusy.value = true
  voteError.value = ''
  let confirmed = false
  try {
    if (!mockMode) {
      if (!personal && !auth.getAccessToken()) throw new Error('Vuelve a autorizar la cuenta para votar.')
      await session.setLiked(owner, id, liked)
    }
    if (session !== voter) return
    confirmed = true
    const likedAt = liked ? new Date(Math.floor(Date.now() / 1000) * 1000).toISOString() : null
    sessionVotes.value.set(id, likedAt)
    await setCachedVideoLike(owner, id, likedAt)
  } catch (cause) {
    if (session === voter && !confirmed) deferPersonalIntent(cause, 'shorts-like', id, liked)
    if (session === voter && current.value?.id === id && !(cause instanceof PersonalAccessExpired)) {
      voteError.value = confirmed
        ? 'YouTube confirmó el cambio, pero no se pudo guardar en la aplicación.'
        : cause instanceof Error ? cause.message : 'No se pudo registrar el voto.'
    }
  } finally {
    if (session === voter) voteBusy.value = false
  }
}

watch(() => personal && ready.value && !refreshing.value, (available) => {
  if (available) void resumePersonalIntents('shorts-like', setLike)
})

function restoreProgress(saved: VerticalProgress | null) {
  if (saved?.resetId !== progress.value?.resetId) {
    history.value = []
    review.value = null
    autoplay.value = false
    entryReference.value = cachedReference.value
  }
  progress.value = saved
}

async function resetLastSeen() {
  const liked = cachedReference.value
  if (!canReset.value || !liked) return
  const owner = accountId.value
  resetting.value = true
  resetError.value = ''
  try {
    const saved = await resetProgress(liked)
    if (owner !== accountId.value || !connected.value) return
    restoreProgress(saved)
    storageFailed.value = false
    await nextTick()
    const target = stage.value ?? emptyQueue.value
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'start' })
  } catch {
    if (owner === accountId.value) resetError.value = 'No se pudo restablecer la fecha del último visto. Vuelve a intentarlo.'
  } finally {
    resetting.value = false
  }
}

function syncProgress(event: StorageEvent) {
  const owner = accountId.value
  if (personal || !owner || (event.key !== null && event.key !== verticalProgressKey(owner))) return
  if (event.newValue === null) {
    window.location.reload()
    return
  }
  restoreProgress(readVerticalProgress(owner))
}

onMounted(() => window.addEventListener('storage', syncProgress))
onBeforeUnmount(() => {
  window.removeEventListener('storage', syncProgress)
  voter?.close()
  voter = undefined
})
</script>

<template>
  <WatchloadStartup v-if="startupState !== 'ready'" :error="startupState === 'error' ? error?.message : undefined" @retry="refreshQueue" />
  <main v-else class="text-slate-800">
    <section v-if="current" ref="stage" tabindex="-1" aria-labelledby="playing-title" class="playback-screen">
      <VerticalPlayer
        :key="progress?.resetId ?? accountId ?? undefined" :video="current" :reset-id="progress?.resetId"
        :start="progress?.id === current.id ? progress.seconds : 0" :autoplay="autoplay"
        @position="savePosition"
      />
      <div class="playback-controls">
        <div class="mx-auto grid max-w-lg grid-cols-3 gap-2">
          <button class="play-button" type="button" :disabled="resetting || (historyPosition === 0 && !previousLiked)" @click="previous">
            <SkipBack class="size-4 shrink-0" aria-hidden="true" /> Anterior
          </button>
          <button class="play-button" type="button" :aria-pressed="liked" :aria-busy="voteBusy" :disabled="refreshing || resetting || voteBusy" @click="toggleLike">
            <ThumbsUp class="size-4 shrink-0" :class="{ 'fill-current': liked }" aria-hidden="true" />
            <span>Me gusta<span class="sr-only"> en YouTube</span></span>
          </button>
          <button class="play-button primary" type="button" :disabled="resetting" @click="next">
            Siguiente <SkipForward class="size-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
        <a v-if="cancelConsent && voteConsentUrl" :href="voteConsentUrl" target="_blank" rel="noopener noreferrer" class="play-button mt-2 px-3">
          Abrir autorización de Google
        </a>
        <button v-if="cancelConsent && (!personal || voteConsentUrl)" type="button" class="play-button mt-2 px-3" @click="cancelConsent()">
          Cancelar autorización
        </button>
        <p v-if="voteError" role="alert" class="mt-2 text-sm">{{ voteError }}</p>
      </div>
    </section>

    <div class="shorts-panel mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <header class="mb-4 flex flex-wrap items-center justify-between gap-3 portrait:grid portrait:grid-cols-[minmax(0,1fr)_max-content]">
        <h1 class="text-3xl font-semibold text-slate-950 max-[350px]:portrait:text-2xl">Mis Shorts</h1>
        <BackToDashboardLink />
      </header>
      <YoutubeConnectionPanel
        v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
        :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize"
        @disconnect="disconnectAccount"
      />
      <template v-else>
        <div class="shorts-tools grid gap-4">
          <div class="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-soft">
            <template v-if="current">
              <div aria-live="polite">
                <h2 id="playing-title" class="break-words text-xl font-semibold text-slate-950">{{ current.title }}</h2>
                <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
                  <span v-if="channel" class="inline-flex min-w-0 items-center gap-1.5">
                    <TvMinimalPlay class="size-4 shrink-0" aria-hidden="true" /> {{ channel.title }}
                  </span>
                  <span class="inline-flex items-center gap-1.5">
                    <CalendarDays class="size-4 shrink-0" aria-hidden="true" /> <ShortPublicationDate :key="current.id" :published-at="current.publishedAt" />
                  </span>
                </div>
              </div>
              <div class="channel-actions mt-4 flex gap-2">
                <a :href="current.url" target="_blank" rel="noopener" class="queue-button">
                  <ExternalLink class="size-4 shrink-0" aria-hidden="true" /> Ver en YouTube<span class="sr-only"> (se abre en otra pestaña)</span>
                </a>
                <button class="queue-button" type="button" :disabled="resetting || savingChannel || refreshing" @click="hideChannel(current.channelId)">
                  <EyeOff class="size-4 shrink-0" aria-hidden="true" />
                  {{ onlyShorts(channelRule(current.channelId)) ? 'Excluir canal' : 'No ver Shorts de este canal' }}
                </button>
              </div>
            </template>
            <p v-else-if="!ready" role="status">
              {{ referenceError || (error && error.kind !== 'partial_channel' ? 'La cola no está disponible. Puedes volver a actualizarla.' : 'Cargando tus Shorts…') }}
            </p>
            <p v-else ref="emptyQueue" tabindex="-1" role="status">
              {{ failedChannelIds.length ? 'No quedan Shorts pendientes entre los vídeos disponibles.'
                : hiddenChannels.length ? 'No quedan Shorts pendientes de los canales que has elegido ver.'
                  : videos.length ? 'Estás al día. No quedan Shorts pendientes.' : 'No hay Shorts en tus suscripciones en los últimos 30 días.' }}
            </p>
          </div>
          <div class="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-5">
            <div class="flex flex-wrap items-center gap-2">
              <ListVideo class="size-5 shrink-0 text-slate-600" aria-hidden="true" />
              <h2 class="font-semibold text-slate-950">Cola de Shorts</h2>
              <span v-if="ready" class="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800">
                {{ formatInteger(pending.length) }} {{ pending.length === 1 ? 'pendiente' : 'pendientes' }}
              </span>
            </div>
            <p class="mt-2 text-sm text-slate-600">Tus suscripciones · Últimos 30 días<span class="portrait:hidden"> · Más antiguos primero</span></p>
            <div class="mt-4 flex flex-wrap gap-2 portrait:flex-col">
              <button type="button" class="queue-button" :disabled="voteBusy || resetting || refreshing || savingChannel" @click="refreshQueue">
                <RefreshCw class="size-4 shrink-0" aria-hidden="true" /> {{ refreshing ? 'Actualizando…' : 'Actualizar' }}
              </button>
              <button
                type="button" class="queue-button" :disabled="!canReset"
                :aria-describedby="publicationsReady && cachedReference === null ? 'reset-no-likes' : undefined" @click="resetLastSeen"
              >
                <RotateCcw class="size-4 shrink-0" aria-hidden="true" /> reset fecha último visto
              </button>
              <NuxtLink to="/canales-ocultos/" class="queue-button">
                <Users class="size-4 shrink-0" aria-hidden="true" /> Canales ocultos ({{ formatInteger(hiddenChannels.length) }})
              </NuxtLink>
            </div>
            <p v-if="publicationsReady && cachedReference === null" id="reset-no-likes" class="mt-2 text-sm text-slate-600">
              No hay Shorts disponibles con «Me gusta» para restablecer la fecha.
            </p>
            <p v-if="resetError" role="alert" class="mt-2 text-sm text-red-800">{{ resetError }}</p>
          </div>
        </div>
        <div class="mt-3 space-y-2">
          <p v-if="error && error.kind !== 'partial_channel'" role="alert" class="text-sm text-red-800">{{ error.message }}</p>
          <p v-if="channelError" role="alert" class="text-sm text-red-800">{{ channelError }}</p>
          <p v-if="referenceError && ready && progress" role="status">Se conserva tu posición guardada. {{ referenceError }}</p>
          <p v-if="storageFailed" role="alert">No se ha podido guardar tu posición.</p>
        </div>
      </template>
      <FirefoxInstallHelp />
    </div>
  </main>
</template>

<style scoped>
.playback-screen {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  height: 100vh;
  height: 100dvh;
  background: black;
}
.playback-controls {
  padding: .5rem max(.5rem, env(safe-area-inset-right)) max(.5rem, env(safe-area-inset-bottom)) max(.5rem, env(safe-area-inset-left));
  @apply bg-slate-950 text-white;
}
.play-button {
  @apply inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-md bg-slate-800 px-1 text-sm font-semibold hover:bg-slate-700 disabled:opacity-60;
}
.play-button.primary {
  @apply bg-red-700 hover:bg-red-800;
}
.shorts-panel {
  container: shorts-panel / inline-size;
}
@container shorts-panel (min-width: 46rem) {
  .shorts-tools {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  }
}
.queue-button {
  @apply inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60;
}
@container shorts-panel (max-width: 28rem) {
  .channel-actions .queue-button {
    @apply flex-auto gap-1 px-1 text-xs;
  }
}
</style>
