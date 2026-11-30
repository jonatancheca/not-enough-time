<script setup lang="ts">
import { ArrowLeft, SkipForward, ThumbsUp } from '@lucide/vue'
import { createYouTubeVoter } from '~/lib/youtubeVote'
import {
  getVerticalVideos, pendingVerticals, readVerticalProgress, verticalProgressKey,
  type VerticalProgress
} from '~/lib/verticalQueue'
import type { PublishedVideo } from '~/lib/youtubeTypes'

useSeoMeta({ title: 'Mis verticales · Not Enough Time' })
const { auth, accountId, syncState, refreshing, error, mockMode, refresh, disconnectAccount, markCachedVideoLiked, personal, profile, saveProgress, voteClientId } = useYoutubeWatchload()
const connected = computed(() => mockMode || auth.status.value === 'connected')
const snapshot = computed(() => syncState.value?.snapshot)
const progress = shallowRef<VerticalProgress | null>(null)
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
  storageFailed.value = false
  history.value = []
  review.value = null
  autoplay.value = false
  upgradingCache = false
}, { immediate: true, flush: 'sync' })

const videos = computed(() => getVerticalVideos(snapshot.value?.videos ?? [], new Date()))
const legacyCache = computed(() => snapshot.value?.videos.some((video) => video.isVertical === undefined) ?? false)
watch([legacyCache, refreshing], ([old, busy]) => {
  if (old && !busy && !upgradingCache) {
    upgradingCache = true
    void refresh()
  }
})
const missingRatings = computed(() => !progress.value && videos.value.some((video) => video.likedByMe === undefined))
const ready = computed(() => connected.value && snapshot.value?.accountId === accountId.value
  && Boolean(snapshot.value) && !legacyCache.value && !syncState.value?.partial
  && !missingRatings.value && !(syncState.value?.stale && !progress.value))
const pending = computed(() => ready.value ? pendingVerticals(videos.value, progress.value) : [])
const current = computed(() => {
  if (!ready.value) return undefined
  const previousId = review.value === null ? undefined : history.value[review.value]
  return videos.value.find((video) => video.id === previousId) ?? pending.value[0]
})
const channel = computed(() => snapshot.value?.subscriptions.find((item) => item.id === current.value?.channelId))
const liked = computed(() => current.value && (current.value.likedByMe || likedHere.value.has(current.value.id)))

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
  storeProgress({ id: video.id, publishedAt: video.publishedAt, seconds, finished })
}

watch(() => current.value?.id, () => {
  voteError.value = ''
  const video = current.value
  if (video && review.value === null && progress.value?.id !== video.id) checkpoint(video, 0)
})

function savePosition(id: string, seconds: number) {
  const video = current.value
  if (review.value !== null || !video || video.id !== id || progress.value?.finished
    || progress.value?.seconds === seconds) return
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
  const index = (review.value ?? history.value.length) - 1
  if (index >= 0) {
    autoplay.value = false
    review.value = index
  }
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
  <main class="mx-auto w-full max-w-2xl space-y-4 px-4 py-4 text-slate-800 sm:px-6">
    <NuxtLink to="/" class="inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-4">
      <ArrowLeft class="size-4" aria-hidden="true" /> Volver al panel
    </NuxtLink>
    <header class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-3xl font-semibold text-slate-950">Mis verticales</h1>
        <p class="mt-1 text-sm text-slate-600">Tus suscripciones · Últimos 30 días · Más antiguos primero</p>
      </div>
      <button v-if="connected" type="button" class="queue-button" :disabled="refreshing" @click="refresh">
        {{ refreshing ? 'Actualizando…' : 'Actualizar' }}
      </button>
    </header>
    <YoutubeConnectionPanel
      v-if="!connected" :personal="personal" :account-id="accountId" :auth-status="auth.status.value" :auth-error="auth.error.value"
      :disconnecting="false" :show-help="false" @connect="auth.connect" @reauthorize="auth.reauthorize"
      @disconnect="disconnectAccount"
    />
    <template v-else>
      <p v-if="error" role="alert" class="text-sm text-red-800">{{ error.message }}</p>
      <p v-if="!ready" role="status">
        {{ missingRatings || syncState?.partial ? 'Faltan datos para ordenar la cola. Pulsa Actualizar para reintentar.'
          : error ? 'La cola no está disponible. Puedes volver a actualizarla.' : 'Cargando tus verticales…' }}
      </p>
      <section v-else-if="current" aria-labelledby="playing-title" class="overflow-hidden rounded-md border border-slate-200 bg-white shadow-soft">
        <div class="px-4 py-3" aria-live="polite">
          <p class="text-sm text-slate-600">{{ channel?.title }} · {{ new Date(current.publishedAt).toLocaleDateString('es-ES') }}</p>
          <h2 id="playing-title" class="font-semibold text-slate-950">{{ current.title }}</h2>
        </div>
        <VerticalPlayer
          :key="accountId ?? undefined" :video="current"
          :start="progress?.id === current.id ? progress.seconds : 0" :autoplay="autoplay"
          @position="savePosition" @ended="next"
        />
        <div class="flex flex-wrap items-center gap-2 px-4 py-3">
          <button class="queue-button" type="button" :disabled="(review ?? history.length) === 0" @click="previous">Anterior</button>
          <button class="queue-button" type="button" :disabled="voteBusy || liked" @click="like">
            <ThumbsUp class="size-4" aria-hidden="true" />
            {{ liked ? 'Te gusta en YouTube' : voteBusy ? 'Registrando voto…' : 'Me gusta en YouTube' }}
          </button>
          <button class="queue-button primary" type="button" @click="next(current.id)">
            Siguiente <SkipForward class="size-4" aria-hidden="true" />
          </button>
        </div>
        <p v-if="voteError" role="alert" class="px-4 pb-2 text-sm text-red-800">{{ voteError }}</p>
        <div class="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-sm text-slate-600">
          <span>{{ pending.length }} {{ pending.length === 1 ? 'pendiente' : 'pendientes' }}</span>
          <a :href="current.url" target="_blank" rel="noopener" class="inline-flex min-h-11 items-center font-semibold underline">
            Ver en YouTube<span class="sr-only"> (se abre en otra pestaña)</span>
          </a>
        </div>
      </section>
      <p v-else role="status" class="rounded-md border bg-white p-4">
        {{ videos.length ? 'Estás al día. No quedan verticales pendientes.' : 'No hay vídeos verticales en tus suscripciones en los últimos 30 días.' }}
      </p>
      <p v-if="storageFailed" role="alert">No se ha podido guardar tu posición.</p>
    </template>
  </main>
</template>

<style scoped>
.queue-button {
  @apply inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60;
}
.queue-button.primary {
  @apply border-red-700 bg-red-700 text-white hover:bg-red-800;
}
</style>
