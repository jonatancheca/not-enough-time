<script setup lang="ts">
import { ArrowLeft, SkipBack, SkipForward, ThumbsUp } from '@lucide/vue'
import { includesCategory, onlyShorts } from '~/lib/contentRules'
import { createYouTubeVoter } from '~/lib/youtubeVote'
import {
  getVerticalVideos, matchingVerticalProgress, pendingVerticals, readVerticalProgress, verticalProgressKey,
  type VerticalProgress
} from '~/lib/verticalQueue'
import type { PublishedVideo, VerticalLike } from '~/lib/youtubeTypes'

useSeoMeta({ title: 'Mis Shorts · Not Enough Time' })
const { auth, accountId, syncState, failedChannelIds, refreshing, error, mockMode, refresh, disconnectAccount, markCachedVideoLiked, personal, profile, saveProgress, getVerticalReference, voteClientId, channelRule, updateRule, hiddenVideoIds } = useYoutubeWatchload()
const connected = computed(() => mockMode || auth.status.value === 'connected')
const snapshot = computed(() => syncState.value?.snapshot)
const progress = shallowRef<VerticalProgress | null>(null)
// Keep the entry vote fixed until the next visit, even when the viewer votes during playback.
const entryReference = shallowRef<VerticalLike | null>()
const referenceError = ref('')
const referenceAttempt = ref(0)
const stage = ref<HTMLElement | null>(null)
const emptyQueue = ref<HTMLElement | null>(null)
const savingChannel = ref(false)
const channelError = ref('')
const storageFailed = ref(false)
const history = ref<string[]>([])
const review = ref<number | null>(null)
const autoplay = ref(false)
const voteBusy = ref(false)
const voteError = ref('')
const likedHere = ref(new Set<string>())
let voter: ReturnType<typeof createYouTubeVoter> | undefined
let upgradingCache = false

watch([accountId, connected], ([id, available]) => {
  voter?.close()
  voter = undefined
  voteBusy.value = false
  voteError.value = ''
  likedHere.value = new Set()
  progress.value = id && available ? (personal ? profile.value?.progress ?? null : readVerticalProgress(id)) : null
  channelError.value = ''
  storageFailed.value = false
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
const videos = computed(() => getVerticalVideos(availablePublications.value, new Date()))
const legacyCache = computed(() => availablePublications.value.some((video) => video.orientation === undefined && video.isVertical === undefined))
watch([legacyCache, refreshing], ([old, busy]) => {
  if (old && !busy && !upgradingCache) {
    upgradingCache = true
    void refresh()
  }
})
const publicationsReady = computed(() => connected.value && Boolean(accountId.value) && snapshot.value?.accountId === accountId.value
  && !legacyCache.value && !(syncState.value?.stale && !progress.value))
const candidateIds = computed(() => videos.value.map((video) => video.id))
watch([accountId, publicationsReady, candidateIds, referenceAttempt], async ([owner, available, ids], _, onCleanup) => {
  if (!owner || !available || !ids.length || entryReference.value !== undefined) return
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  referenceError.value = ''
  try {
    const reference = await getVerticalReference(ids, controller.signal)
    if (!controller.signal.aborted) entryReference.value = reference
  } catch {
    if (!controller.signal.aborted) referenceError.value = 'No se pudo consultar tu último «Me gusta». Pulsa Actualizar para reintentar.'
  }
}, { immediate: true })

async function refreshQueue() {
  await refresh()
  if (referenceError.value) referenceAttempt.value++
}

const playbackReference = computed(() => entryReference.value === undefined && referenceError.value
  ? progress.value?.reference
  : entryReference.value)
const ready = computed(() => publicationsReady.value && (!videos.value.length || playbackReference.value !== undefined))
const resume = computed(() => matchingVerticalProgress(progress.value, playbackReference.value ?? null))
const pending = computed(() => ready.value ? pendingVerticals(videos.value, resume.value, playbackReference.value ?? null) : [])
const current = computed(() => {
  if (!ready.value) return undefined
  const previousId = review.value === null ? undefined : history.value[review.value]
  return videos.value.find((video) => video.id === previousId) ?? pending.value[0]
})
const channel = computed(() => snapshot.value?.subscriptions.find((item) => item.id === current.value?.channelId))
function hasLike(video: PublishedVideo) {
  return video.likedByMe === true || likedHere.value.has(video.id) || playbackReference.value?.id === video.id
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

async function changeChannelVisibility(channelId: string, hidden: boolean) {
  if (savingChannel.value || refreshing.value) return
  const owner = accountId.value
  savingChannel.value = true
  channelError.value = ''
  try {
    if (hidden) autoplay.value = true
    if (hidden) await updateRule(channelId, 'hideShorts', true)
    else if (channelRule(channelId).excluded) await updateRule(channelId, 'excluded', false)
    else await updateRule(channelId, 'short', true)
    if (hidden && owner === accountId.value) {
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

function storeProgress(next: VerticalProgress) {
  if (!accountId.value || !connected.value) return
  progress.value = next
  void saveProgress(next).then(() => {
    storageFailed.value = false
  }, () => {
    storageFailed.value = true
  })
}

function checkpoint(video: PublishedVideo, seconds: number, finished = false) {
  storeProgress({ id: video.id, publishedAt: video.publishedAt, seconds, finished, reference: playbackReference.value ?? null })
}

watch(() => current.value?.id, () => {
  voteError.value = ''
  const video = current.value
  if (video && review.value === null && resume.value?.id !== video.id) checkpoint(video, 0)
})

function savePosition(id: string, seconds: number) {
  const video = current.value
  if (review.value !== null || !video || video.id !== id || resume.value?.finished
    || resume.value?.seconds === seconds) return
  checkpoint(video, seconds)
}

function next(id: string) {
  const video = current.value
  if (!video || video.id !== id) return
  autoplay.value = true
  if (review.value !== null) {
    review.value = review.value + 1 < history.value.length ? review.value + 1 : null
    return
  }
  history.value.push(id)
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

async function like() {
  const video = current.value
  const owner = accountId.value
  if (!video || !owner || voteBusy.value || liked.value) return
  voter ??= createYouTubeVoter(voteClientId.value)
  const session = voter
  voteBusy.value = true
  voteError.value = ''
  try {
    if (!mockMode) {
      if (!personal && !auth.getAccessToken()) throw new Error('Vuelve a autorizar la cuenta para votar.')
      await session.like(owner, video.id)
    }
    if (session !== voter) return
    likedHere.value.add(video.id)
    await markCachedVideoLiked(owner, video.id)
  } catch (cause) {
    if (session === voter && current.value?.id === video.id) {
      voteError.value = likedHere.value.has(video.id)
        ? 'El voto se registró en YouTube, pero no se pudo actualizar en la aplicación.'
        : cause instanceof Error ? cause.message : 'No se pudo registrar el voto.'
    }
  } finally {
    if (session === voter) voteBusy.value = false
  }
}

function syncProgress(event: StorageEvent) {
  const owner = accountId.value
  if (personal || !owner || (event.key !== null && event.key !== verticalProgressKey(owner))) return
  if (event.newValue === null) {
    window.location.reload()
    return
  }
  progress.value = readVerticalProgress(owner)
}

onMounted(() => window.addEventListener('storage', syncProgress))
onBeforeUnmount(() => {
  window.removeEventListener('storage', syncProgress)
  voter?.close()
  voter = undefined
})
</script>

<template>
  <main class="text-slate-800">
    <section v-if="current" ref="stage" tabindex="-1" aria-labelledby="playing-title" class="playback-screen">
      <VerticalPlayer
        :key="accountId ?? undefined" :video="current"
        :start="resume?.id === current.id ? resume.seconds : 0" :autoplay="autoplay"
        @position="savePosition" @ended="next"
      />
      <div class="playback-controls">
        <div class="mx-auto grid max-w-lg grid-cols-3 gap-2">
          <button class="play-button" type="button" :disabled="historyPosition === 0 && !previousLiked" @click="previous">
            <SkipBack class="size-4 shrink-0" aria-hidden="true" /> Anterior
          </button>
          <button class="play-button" type="button" :disabled="voteBusy || liked" @click="like">
            <ThumbsUp class="size-4 shrink-0" aria-hidden="true" />
            <span>{{ liked ? 'Te gusta' : voteBusy ? 'Votando…' : 'Me gusta' }}<span class="sr-only"> en YouTube</span></span>
          </button>
          <button class="play-button primary" type="button" @click="next(current.id)">
            Siguiente <SkipForward class="size-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>

    <div class="mx-auto w-full max-w-2xl space-y-4 px-4 py-5 sm:px-6">
      <h1 class="text-3xl font-semibold text-slate-950">Mis Shorts</h1>
      <YoutubeConnectionPanel
        v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
        :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize"
        @disconnect="disconnectAccount"
      />
      <template v-else>
        <div v-if="current" class="space-y-2">
          <div aria-live="polite">
            <h2 id="playing-title" class="text-xl font-semibold text-slate-950">{{ current.title }}</h2>
            <p class="text-sm text-slate-600">
              {{ channel?.title }} · <ShortPublicationDate :key="current.id" :published-at="current.publishedAt" />
            </p>
          </div>
          <p>{{ pending.length }} {{ pending.length === 1 ? 'pendiente' : 'pendientes' }}</p>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button class="queue-button" type="button" :disabled="savingChannel || refreshing" @click="changeChannelVisibility(current.channelId, true)">
              {{ onlyShorts(channelRule(current.channelId)) ? 'Excluir canal' : 'No ver Shorts de este canal' }}
            </button>
            <a :href="current.url" target="_blank" rel="noopener" class="inline-flex min-h-11 items-center text-sm font-semibold underline">
              Ver en YouTube<span class="sr-only"> (se abre en otra pestaña)</span>
            </a>
          </div>
        </div>
        <p v-else-if="!ready" role="status">
          {{ referenceError || (error && error.kind !== 'partial_channel' ? 'La cola no está disponible. Puedes volver a actualizarla.' : 'Cargando tus Shorts…') }}
        </p>
        <p v-else ref="emptyQueue" tabindex="-1" role="status" class="rounded-md border bg-white p-4">
          {{ failedChannelIds.length ? 'No quedan Shorts pendientes entre los vídeos disponibles.'
            : hiddenChannels.length ? 'No quedan Shorts pendientes de los canales que has elegido ver.'
              : videos.length ? 'Estás al día. No quedan Shorts pendientes.' : 'No hay Shorts en tus suscripciones en los últimos 30 días.' }}
        </p>
        <p v-if="error && error.kind !== 'partial_channel'" role="alert" class="text-sm text-red-800">{{ error.message }}</p>
        <p v-if="channelError" role="alert" class="text-sm text-red-800">{{ channelError }}</p>
        <p v-if="voteError" role="alert" class="text-sm text-red-800">{{ voteError }}</p>
        <p v-if="referenceError && ready && progress" role="status">Se conserva tu posición guardada. {{ referenceError }}</p>
        <p v-if="storageFailed" role="alert">No se ha podido guardar tu posición.</p>
        <p v-if="failedChannelIds.length" role="status" class="text-sm text-slate-600">
          {{ failedChannelIds.length === 1 ? 'No se pudo actualizar 1 canal.' : `No se pudieron actualizar ${failedChannelIds.length} canales.` }}
        </p>
        <details v-if="hiddenChannels.length" class="rounded-md border bg-white px-3">
          <summary class="cursor-pointer py-3 font-semibold">Canales ocultos ({{ hiddenChannels.length }})</summary>
          <ul class="divide-y">
            <li v-for="item in hiddenChannels" :key="item.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{{ item.title }}</span>
              <button
                class="queue-button" type="button" :disabled="savingChannel || refreshing"
                :aria-label="channelRule(item.id).excluded ? `Volver a incluir canal ${item.title}` : `Volver a ver Shorts de ${item.title}`" @click="changeChannelVisibility(item.id, false)"
              >
                {{ channelRule(item.id).excluded ? 'Volver a incluir canal' : 'Volver a ver' }}
              </button>
            </li>
          </ul>
        </details>
        <p class="text-sm text-slate-600">Tus suscripciones · Últimos 30 días · Más antiguos primero</p>
        <button type="button" class="queue-button" :disabled="refreshing || savingChannel" @click="refreshQueue">
          {{ refreshing ? 'Actualizando…' : 'Actualizar' }}
        </button>
      </template>
      <NuxtLink to="/" class="flex min-h-11 w-fit items-center gap-2 text-sm font-semibold underline underline-offset-4">
        <ArrowLeft class="size-4" aria-hidden="true" /> Volver al panel
      </NuxtLink>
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
.queue-button {
  @apply inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60;
}
</style>
