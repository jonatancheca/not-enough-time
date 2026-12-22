<script setup lang="ts">
import { loadYouTubePlayer, type YouTubePlayer } from '~/lib/youtubePlayer'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const props = defineProps<{ video: PublishedVideo, start: number, autoplay: boolean, resetId?: string, mosaic?: boolean }>()
const emit = defineEmits<{
  started: []
  playing: [value: boolean]
  ended: []
  position: [id: string, seconds: number, resetId?: string]
}>()
const frame = ref<HTMLIFrameElement | null>(null)
const error = ref('')
const featurePolicy = (document as Document & { featurePolicy?: { features(): string[] } }).featurePolicy
const availablePermissions = featurePolicy?.features()
const permissions = [
  'fullscreen', 'picture-in-picture',
  ...['autoplay', 'encrypted-media'].filter((permission) => availablePermissions?.includes(permission))
].join('; ')

function embedUrl() {
  const source = new URL(`https://www.youtube.com/embed/${encodeURIComponent(props.video.id)}`)
  source.search = new URLSearchParams({
    enablejsapi: '1', playsinline: '1', rel: '0', origin: window.location.origin,
    start: String(Math.floor(props.start)), autoplay: props.autoplay ? '1' : '0'
  }).toString()
  return source.href
}

const source = ref(embedUrl())
let embeddedId = props.video.id
let ready = false
let player: YouTubePlayer | undefined
let active = true
let started = false
let timer: ReturnType<typeof setInterval> | undefined

function selectVideo() {
  if (ready && player) {
    const selection = { videoId: props.video.id, startSeconds: props.start }
    if (props.autoplay && !document.hidden) player.loadVideoById(selection)
    else player.cueVideoById(selection)
  } else if (!player) {
    source.value = embedUrl()
  } else {
    // Wait for onReady before sending a command to the attached iframe.
    return
  }
  embeddedId = props.video.id
}

watch(() => props.video.id, () => {
  started = false
  error.value = ''
  selectVideo()
})

function isSelectedVideo() {
  const url = player?.getVideoUrl?.()
  return url && URL.parse(url)?.searchParams.get('v') === props.video.id
}

function save() {
  if (!started || !player || !isSelectedVideo()) return
  const seconds = player.getCurrentTime()
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0) {
    emit('position', props.video.id, Math.floor(seconds), props.resetId)
  }
}

onMounted(async () => {
  window.addEventListener('pagehide', save)
  document.addEventListener('visibilitychange', save)
  try {
    const api = await loadYouTubePlayer()
    if (!active || !frame.value) return
    player = new api.Player(frame.value, {
      events: {
        onReady() {
          ready = true
          if (active && embeddedId !== props.video.id) selectVideo()
        },
        onAutoplayBlocked() {
          if (active) error.value = 'Pulsa reproducir en el vídeo para continuar.'
        },
        onStateChange({ data }) {
          if (!active || !isSelectedVideo()) return
          // Buffering should not resize the iframe or bring the dialog controls back.
          if (props.mosaic && (data === 1 || data === 2 || data === 0)) emit('playing', data === 1)
          if (data === 1) {
            if (!started) emit('started')
            started = true
            error.value = ''
          }
          if (data === 2 || data === 0) save()
          if (data === 0) {
            started = false
            emit('ended')
          }
        },
        onError() {
          if (!active) return
          if (props.mosaic) emit('playing', false)
          error.value = 'Este vídeo no se puede reproducir aquí. Puedes abrirlo en YouTube.'
        }
      }
    })
    timer = setInterval(save, props.mosaic ? 10000 : 1000)
  } catch {
    if (active) error.value = 'No se pudo conectar con los controles de YouTube.'
  }
})

onBeforeUnmount(() => {
  save()
  active = false
  clearInterval(timer)
  document.removeEventListener('visibilitychange', save)
  window.removeEventListener('pagehide', save)
  player?.destroy()
})
</script>

<template>
  <div class="flex min-h-0 flex-col bg-black">
    <iframe
      ref="frame"
      :allow="permissions"
      :src="source"
      :title="`Reproductor de YouTube · ${video.title}`"
      class="min-h-0 w-full flex-1 border-0"
      referrerpolicy="strict-origin-when-cross-origin"
      allowfullscreen
    />
    <p v-if="error" role="status" class="bg-amber-50 px-3 py-1 text-sm text-amber-900">{{ error }}</p>
  </div>
</template>
