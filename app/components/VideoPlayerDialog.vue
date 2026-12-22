<script setup lang="ts">
import { X } from '@lucide/vue'
import { playbackUrl } from '~/lib/playbackPositions'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const props = defineProps<{
  positions: Record<string, number>
  playback?: (video: PublishedVideo) => Promise<{ start: number, save: (seconds: number) => void }>
}>()
const emit = defineEmits<{ closed: [], started: [] }>()
const start = ref<number>()
const playing = ref(false)
let checkpoint: ((seconds: number) => void) | undefined
const dialog = ref<HTMLDialogElement>()
const screen = ref<HTMLElement>()
const selected = shallowRef<PublishedVideo>()
let enteredFullscreen = false
let closing = false
let opener: HTMLElement | null = null
let offset = 0

async function openPlayer(video: PublishedVideo, event: MouseEvent) {
  if (!screen.value || !dialog.value) return
  selected.value = video
  start.value = undefined
  checkpoint = undefined
  opener = event.currentTarget as HTMLElement
  offset = window.scrollY
  dialog.value.showModal()
  // Request fullscreen during the tap, before waiting for a saved position.
  void screen.value.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
  const playback = await props.playback?.(video)
  if (selected.value !== video || closing) return
  checkpoint = playback?.save
  start.value = playback?.start ?? 0
}

async function restart() {
  const save = checkpoint
  // Ignore the old iframe's final checkpoint while replacing it.
  checkpoint = undefined
  start.value = 0
  save?.(0)
  await nextTick()
  checkpoint = save
}

function finish() {
  checkpoint?.(0)
  void closePlayer()
}

async function closePlayer() {
  if (!selected.value || closing) return
  closing = true
  if (document.fullscreenElement && screen.value?.contains(document.fullscreenElement)) {
    await document.exitFullscreen().catch(() => {})
  }
  dialog.value?.close()
  playing.value = false
  selected.value = undefined
  enteredFullscreen = false
  await nextTick()
  opener?.focus({ preventScroll: true })
  window.scrollTo({ top: offset, behavior: 'instant' })
  closing = false
  emit('closed')
}

function fullscreenChanged() {
  if (!selected.value) return
  if (document.fullscreenElement) enteredFullscreen = true
  else if (enteredFullscreen) closePlayer()
}

onMounted(() => document.addEventListener('fullscreenchange', fullscreenChanged))
onBeforeUnmount(() => document.removeEventListener('fullscreenchange', fullscreenChanged))

defineExpose({ open: openPlayer, close: closePlayer, isOpen: computed(() => Boolean(selected.value)) })
</script>

<template>
  <dialog ref="dialog" class="video-dialog" :aria-label="selected?.title || 'Reproductor de YouTube'" @cancel.prevent="closePlayer">
    <div ref="screen" class="flex h-full flex-col bg-black text-white">
      <header v-show="!playing" class="flex items-center justify-between gap-3 px-4">
        <span class="truncate font-semibold">{{ selected?.title }}</span>
        <button type="button" autofocus class="inline-flex min-h-11 items-center gap-1 px-2" @click="closePlayer">
          <X class="size-5" aria-hidden="true" /> Cerrar
        </button>
      </header>
      <p v-if="selected && start === undefined" role="status" class="m-auto">Recuperando posición…</p>
      <VerticalPlayer
        v-if="selected && start !== undefined" :key="start" :video="selected" :start="start" autoplay mosaic class="flex-1"
        @position="(_, seconds) => checkpoint?.(seconds)" @playing="playing = $event" @started="emit('started')" @ended="finish"
      />
      <slot v-if="selected" name="footer" />
      <div v-if="selected" v-show="!playing" class="flex flex-wrap items-center justify-end gap-x-3 px-4 text-sm">
        <button v-if="start" type="button" class="mr-auto min-h-11 underline" @click="restart">Empezar desde el principio</button>
        <a :href="playbackUrl(selected.url, positions[selected.id])" target="_blank" rel="noopener noreferrer" class="py-3 underline">Abrir en YouTube</a>
      </div>
    </div>
  </dialog>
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

.video-dialog:modal,
.video-dialog::backdrop {
  overscroll-behavior: contain;
}

.video-dialog::backdrop {
  overflow: hidden;
}
</style>
