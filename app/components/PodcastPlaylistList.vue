<script setup lang="ts">
import { ArrowUpToLine, GripVertical, Trash2 } from '@lucide/vue'
import { playbackUrl } from '~/lib/playbackPositions'
import { podcastMovePositions, type PodcastDestination, type PodcastEntry } from '~/lib/podcasts'
import { formatDuration, formatPosition } from '~/lib/watchload'

const props = defineProps<{ entries: PodcastEntry[], positions: Record<string, number>, busy: boolean, openInYouTube: boolean }>()
const emit = defineEmits<{
  move: [id: string, destination: PodcastDestination]
  play: [entry: PodcastEntry, event: MouseEvent]
  announce: [message: string]
  remove: [entry: PodcastEntry, trigger: HTMLElement]
}>()

const list = useTemplateRef('list')
const publicationId = useId()
const publicationDate = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' })
const picked = shallowRef<{ id: string, handle: HTMLElement }>()
const playbackDisabled = computed(() => props.busy || Boolean(picked.value))
const pickedTitle = computed(() => props.entries.find((entry) => entry.id === picked.value?.id)?.title)
const draggingId = ref<string>()
const dropBefore = ref<string | null>()
const dragOffset = ref(0)
let drag: { id: string, pointerId: number, handle: HTMLElement, startY: number, scrollY: number, y: number } | undefined
let frame = 0
let previousFrame: number | undefined
let suppressClick = false
let pendingFocus: { handle: HTMLElement, previous: Element | null } | undefined

function move(id: string, destination: PodcastDestination, handle: HTMLElement) {
  if (props.busy) return
  const { from, to } = podcastMovePositions(props.entries, id, destination)
  if (from === to) return
  pendingFocus = { handle, previous: document.activeElement }
  emit('move', id, destination)
}

watch([() => props.busy, () => props.entries], ([busy]) => {
  if (busy) {
    picked.value = undefined
    stopDrag()
  }
  if (!pendingFocus) return
  const { handle, previous } = pendingFocus
  if (!busy) pendingFocus = undefined
  const active = document.activeElement
  if (!handle.isConnected || (active !== previous && active !== handle && active !== document.body)) return
  const row = handle.closest('li')
  row?.getAnimations?.().forEach((animation) => animation.finish())
  row?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  handle.focus({ preventScroll: true })
}, { flush: 'post' })

function cancelPick() {
  if (!picked.value) return
  const { handle } = picked.value
  picked.value = undefined
  handle.focus({ preventScroll: true })
  emit('announce', 'Movimiento cancelado.')
}

function placePicked(before: string | null) {
  if (!picked.value) return
  const { id, handle } = picked.value
  picked.value = undefined
  handle.focus({ preventScroll: true })
  move(id, { before }, handle)
}

function chooseItem(entry: PodcastEntry, event: MouseEvent) {
  if (suppressClick && event.detail > 0) {
    suppressClick = false
    return
  }
  if (props.busy || props.entries.length < 2) return
  if (picked.value?.id === entry.id) cancelPick()
  else if (picked.value) placePicked(entry.id)
  else if (entry.videoId) {
    picked.value = { id: entry.id, handle: event.currentTarget as HTMLElement }
    emit('announce', `Elige un tirador para colocar «${entry.title}» antes de otro episodio, o pulsa «Colocar al final».`)
  }
}

function startDrag(entry: PodcastEntry, event: PointerEvent) {
  suppressClick = false
  if (props.busy || picked.value || drag || !entry.videoId || props.entries.length < 2 || !event.isPrimary || event.button !== 0) return
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  drag = { id: entry.id, pointerId: event.pointerId, handle, startY: event.clientY, scrollY: window.scrollY, y: event.clientY }
}

function updateDrop() {
  if (!drag || !list.value) return
  dragOffset.value = drag.y - drag.startY + window.scrollY - drag.scrollY
  const siblings = list.value.querySelectorAll<HTMLElement>('[data-podcast-entry]')
  const before = [...siblings].find((row) => {
    if (row.dataset.podcastEntry === drag?.id) return false
    const { top, height } = row.getBoundingClientRect()
    return drag!.y < top + height / 2
  })?.dataset.podcastEntry ?? null
  const { from, to } = podcastMovePositions(props.entries, drag.id, { before })
  dropBefore.value = from === to ? undefined : before
}

function autoScroll(now: number) {
  if (!drag || !draggingId.value) return
  const edge = Math.min(64, window.innerHeight / 3)
  const beyondBottom = Math.max(0, drag.y - (window.innerHeight - edge))
  const beyondTop = Math.max(0, edge - drag.y)
  const speed = Math.max(-1, Math.min(1, (beyondBottom - beyondTop) / 80))
  const elapsed = Math.min(32, now - (previousFrame ?? now))
  previousFrame = now
  const scrollY = window.scrollY
  if (speed) window.scrollBy({ top: speed * elapsed, behavior: 'instant' })
  if (window.scrollY !== scrollY) updateDrop()
  frame = requestAnimationFrame(autoScroll)
}

function moveDrag(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId) return
  drag.y = event.clientY
  if (!draggingId.value) {
    if (Math.abs(drag.y - drag.startY) < 6) return
    draggingId.value = drag.id
    frame = requestAnimationFrame(autoScroll)
  }
  updateDrop()
}

function stopDrag(event?: PointerEvent) {
  if (!drag || (event && drag.pointerId !== event.pointerId)) return
  const { id, handle, pointerId } = drag
  const before = dropBefore.value
  suppressClick = Boolean(draggingId.value)
  drag = undefined
  draggingId.value = undefined
  dropBefore.value = undefined
  previousFrame = undefined
  cancelAnimationFrame(frame)
  if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
  if (event?.type === 'pointerup' && before !== undefined) move(id, { before }, handle)
  else if (suppressClick && event?.type !== 'pointerup') emit('announce', 'Movimiento cancelado.')
}

function cancelMove(event: KeyboardEvent) {
  if (!drag && !picked.value) return
  event.preventDefault()
  stopDrag()
  cancelPick()
}

onBeforeUnmount(() => stopDrag())
</script>

<template>
  <div ref="list" :aria-busy="busy" @keydown.esc="cancelMove">
    <div v-if="pickedTitle" class="mb-3 flex flex-wrap items-center gap-x-4 rounded-lg border border-sky-200 bg-sky-50 px-3 text-sm text-slate-800">
      <p class="py-2">Elige dónde colocar «{{ pickedTitle }}».</p>
      <button type="button" class="min-h-11 font-semibold underline" @click="placePicked(null)">Colocar al final</button>
      <button type="button" class="min-h-11 font-semibold underline" @click="cancelPick">Cancelar</button>
    </div>
    <TransitionGroup tag="ol" name="episode" class="relative space-y-3" :class="{ 'drop-at-end': dropBefore === null }" aria-label="Episodios de Podcasts">
      <li
        v-for="(entry, index) in entries" :key="entry.id" :data-podcast-entry="entry.id"
        class="episode-row relative grid min-w-0 scroll-my-3 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-white p-2 sm:grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:gap-3 sm:p-3"
        :class="{ 'drop-before': dropBefore === entry.id, 'dragged-episode': draggingId === entry.id, 'ring-2 ring-sky-600': picked?.id === entry.id }"
        :style="draggingId === entry.id ? { translate: `0 ${dragOffset}px` } : undefined"
      >
        <component
          :is="openInYouTube ? 'a' : 'button'" v-if="entry.video"
          v-bind="openInYouTube ? {
            href: playbackDisabled ? undefined : playbackUrl(entry.video.url, positions[entry.video.id]),
            target: '_blank',
            rel: 'noopener noreferrer'
          } : { type: 'button' }"
          class="col-start-1 row-start-1 flex min-h-11 min-w-0 items-center gap-2 rounded text-left hover:underline sm:gap-4"
          :aria-label="openInYouTube ? `Abrir en YouTube · ${entry.title}` : `Reproducir ${entry.title}`" :aria-disabled="playbackDisabled"
          :aria-describedby="`${publicationId}-${entry.id}`"
          @click="!openInYouTube && !playbackDisabled && emit('play', entry, $event)"
        >
          <span class="relative w-14 shrink-0 overflow-hidden rounded bg-slate-200 sm:w-24">
            <img :src="entry.video.thumbnailUrl" alt="" width="120" height="68" loading="lazy" class="aspect-video h-auto w-full object-cover">
            <PlaybackBar :seconds="positions[entry.video.id]" :duration="entry.video.durationSeconds" />
          </span>
          <span class="min-w-0">
            <span class="block break-words font-semibold leading-snug">{{ entry.title }}</span>
            <span class="text-xs text-slate-600 sm:text-sm">
              {{ entry.video.channelTitle ? `${entry.video.channelTitle} · ` : '' }}{{ formatDuration(entry.video.durationSeconds) }} ·
              <span :id="`${publicationId}-${entry.id}`" class="whitespace-nowrap">
                <span v-if="positions[entry.video.id]" class="sr-only">Posición guardada en la app: {{ formatPosition(positions[entry.video.id]!) }}. </span>
                <span class="sr-only">Publicado el </span><time :datetime="entry.video.publishedAt">{{ publicationDate.format(new Date(entry.video.publishedAt)) }}</time>
              </span>
            </span>
          </span>
        </component>
        <p v-else class="col-start-1 row-start-1 min-w-0 break-words px-1 text-slate-600">{{ entry.title }} <span class="block text-sm">No se puede reproducir aquí.</span></p>
        <button
          type="button" class="col-start-1 row-start-2 inline-flex min-h-11 items-center gap-1.5 justify-self-start rounded px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 aria-disabled:opacity-50 sm:col-start-2 sm:row-start-1"
          :aria-label="`Mover al primero · ${entry.title}`"
          :aria-disabled="busy || Boolean(picked) || !entry.videoId || index === 0"
          @click="!busy && !picked && entry.videoId && index !== 0 && move(entry.id, 'first', $event.currentTarget as HTMLElement)"
        >
          <ArrowUpToLine class="size-4" aria-hidden="true" />Mover al primero
        </button>
        <button
          type="button" class="drag-handle col-start-2 row-span-3 row-start-1 grid size-11 place-items-center rounded text-slate-700 hover:bg-slate-100 aria-disabled:opacity-50 sm:col-start-4 sm:row-span-1"
          :aria-label="picked && picked.id !== entry.id ? `Colocar antes de ${entry.title}` : `Reordenar ${entry.title}`"
          :aria-pressed="picked?.id === entry.id ? true : undefined"
          :aria-disabled="busy || entries.length < 2 || (!picked && !entry.videoId)"
          @click="chooseItem(entry, $event)" @pointerdown="startDrag(entry, $event)" @pointermove="moveDrag"
          @pointerup="stopDrag" @pointercancel="stopDrag" @lostpointercapture="stopDrag"
        >
          <GripVertical class="size-5" aria-hidden="true" />
        </button>
        <button
          type="button" class="col-start-1 row-start-3 inline-flex min-h-11 items-center gap-1.5 justify-self-start rounded px-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 aria-disabled:opacity-50 sm:col-start-3 sm:row-start-1"
          :aria-label="`Retirar · ${entry.title}`" :aria-disabled="busy || Boolean(picked) || Boolean(draggingId)"
          @click="!busy && !picked && !draggingId && emit('remove', entry, $event.currentTarget as HTMLElement)"
        >
          <Trash2 class="size-4" aria-hidden="true" />Retirar
        </button>
      </li>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.drag-handle {
  touch-action: none;
  -webkit-user-select: none;
  user-select: none;
  cursor: grab;
}

.dragged-episode {
  z-index: 1;
  pointer-events: none;
  cursor: grabbing;
  opacity: 0.8;
  box-shadow: 0 4px 12px rgb(15 23 42 / 20%);
}

.drop-before::before,
.drop-at-end::after {
  position: absolute;
  inset-inline: 0;
  height: 3px;
  border-radius: 2px;
  background: var(--ink-sky-600, #0369a1);
  pointer-events: none;
  content: '';
}

.drop-before::before { top: -8px; }
.drop-at-end::after { bottom: -8px; }

@media (forced-colors: active) {
  .drop-before::before,
  .drop-at-end::after { background: Highlight; }
}

@media (prefers-reduced-motion: no-preference) {
  .episode-move { transition: transform 160ms ease; }
}
</style>
