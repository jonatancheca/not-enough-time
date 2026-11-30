<script setup lang="ts">
import { loadYouTubePlayer, type YouTubePlayer } from '~/lib/youtubePlayer'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const props = defineProps<{ video: PublishedVideo, start: number, autoplay: boolean }>()
const emit = defineEmits<{
  position: [id: string, seconds: number]
  ended: [id: string]
}>()
const frame = ref<HTMLIFrameElement | null>(null)
const error = ref('')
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
    emit('position', props.video.id, Math.floor(seconds))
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
          if (data === 1) {
            started = true
            error.value = ''
          }
          if (data === 2) save()
          if (data === 0) {
            started = false
            emit('ended', props.video.id)
          }
        },
        onError() {
          if (active) error.value = 'Este vídeo no se puede reproducir aquí. Puedes abrirlo en YouTube o pasar al siguiente.'
        }
      }
    })
    timer = setInterval(save, 1000)
  } catch {
    if (active) error.value = 'No se pudo conectar con los controles de YouTube. Puedes avanzar con «Siguiente».'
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
  <div>
    <div class="flex justify-center bg-black">
      <iframe
        ref="frame"
        :src="source"
        :title="`Reproductor de YouTube · ${video.title}`"
        class="vertical-frame border-0"
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        referrerpolicy="strict-origin-when-cross-origin"
        allowfullscreen
      />
    </div>
    <p v-if="error" role="status" class="p-3 text-sm text-amber-900">{{ error }}</p>
  </div>
</template>

<style scoped>
.vertical-frame {
  width: min(100%, max(200px, 33svh));
  aspect-ratio: 9 / 16;
  min-height: 200px;
}
</style>
