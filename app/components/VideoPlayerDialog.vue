<script setup lang="ts">
import { X } from '@lucide/vue'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const emit = defineEmits<{ closed: [], started: [] }>()
const dialog = ref<HTMLDialogElement>()
const screen = ref<HTMLElement>()
const selected = shallowRef<PublishedVideo>()
let enteredFullscreen = false
let closing = false
let opener: HTMLElement | null = null
let offset = 0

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
      <header class="flex items-center justify-between gap-3 px-4">
        <span class="truncate font-semibold">{{ selected?.title }}</span>
        <button type="button" autofocus class="inline-flex min-h-11 items-center gap-1 px-2" @click="closePlayer">
          <X class="size-5" aria-hidden="true" /> Cerrar
        </button>
      </header>
      <VerticalPlayer v-if="selected" :video="selected" :start="0" autoplay mosaic class="flex-1" @started="emit('started')" @ended="closePlayer" />
      <slot v-if="selected" name="footer" />
      <a v-if="selected" :href="selected.url" target="_blank" rel="noopener noreferrer" class="self-end px-4 py-2 text-sm underline">Abrir en YouTube</a>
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
