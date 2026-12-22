<script lang="ts">
import { playbackUrl } from '~/lib/playbackPositions'
import { formatDuration, formatPosition } from '~/lib/watchload'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const dates = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })
const times = new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium', hour12: false })
</script>

<script setup lang="ts">
const props = defineProps<{ video: PublishedVideo, position?: number, channel?: string, openInYoutube?: boolean }>()
const emit = defineEmits<{ play: [event: MouseEvent] }>()
const title = useTemplateRef('title')
const titleTip = useId()
const timeTip = useId()
const timeOpen = ref(false)
const publication = computed(() => new Date(props.video.publishedAt))

function prepareTooltip(event: Event) {
  if ((event as ToggleEvent).newState !== 'open') return
  const hint = event.currentTarget as HTMLElement
  if (hint.id === titleTip && title.value && title.value.scrollHeight <= title.value.clientHeight + 1) {
    event.preventDefault()
    return
  }
  if (hint.popover !== 'hint') hint.popover = 'auto'
}
</script>

<template>
  <component
    :is="openInYoutube ? 'a' : 'button'"
    v-bind="openInYoutube ? { href: playbackUrl(video.url, position), target: '_blank', rel: 'noopener noreferrer' } : { type: 'button' }"
    class="group block w-full text-left" :interestfor="titleTip"
    :aria-label="openInYoutube ? 'Abrir en YouTube · ' + video.title : 'Reproducir ' + video.title"
    :aria-description="position ? 'Posición guardada en la app: ' + formatPosition(position) : undefined"
    @click="!openInYoutube && emit('play', $event)"
  >
    <span class="relative block overflow-hidden rounded-lg bg-slate-200">
      <img :src="video.thumbnailUrl" alt="" loading="lazy" width="480" height="270" class="aspect-video h-auto w-full object-cover">
      <PlaybackBar :seconds="position" :duration="video.durationSeconds" />
      <span class="absolute bottom-1.5 right-1.5 rounded bg-black/90 px-1.5 py-0.5 text-xs font-semibold text-white">{{ formatDuration(video.durationSeconds) }}</span>
    </span>
    <span ref="title" class="mt-2 line-clamp-2 h-[2.75em] break-words font-semibold leading-snug group-hover:underline">{{ video.title }}</span>
  </component>
  <span :id="titleTip" role="tooltip" popover="hint" class="card-tooltip" @beforetoggle="prepareTooltip">{{ video.title }}</span>
  <p class="mt-1 text-sm text-slate-600">
    <span v-if="channel">{{ channel }} · </span>
    <button
      type="button" class="min-h-6" :interestfor="timeTip"
      :popovertarget="timeTip" popovertargetaction="show" :aria-expanded="timeOpen" :aria-controls="timeTip"
    >
      <time :datetime="video.publishedAt">{{ dates.format(publication) }}</time>
    </button>
    <span
      :id="timeTip" role="tooltip" popover="hint" class="card-tooltip" @beforetoggle="prepareTooltip"
      @toggle="timeOpen = ($event as ToggleEvent).newState === 'open'"
    >{{ times.format(publication) }}</span>
  </p>
</template>

<style scoped>
.card-tooltip {
  @apply w-max max-w-[min(24rem,90vw)] break-words rounded bg-slate-900 px-2 py-1 text-sm text-white shadow;
}

@supports (position-area: bottom span-right) {
  .card-tooltip {
    inset: auto;
    margin: 0;
    position-area: bottom span-right;
    justify-self: start;
    position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline;
  }
}

@supports not selector(:popover-open) {
  .card-tooltip:not(.\:popover-open) {
    display: none;
  }
}
</style>
