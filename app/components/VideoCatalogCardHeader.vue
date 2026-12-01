<script lang="ts">
import { formatDuration } from '~/lib/watchload'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const dates = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })
const times = new Intl.DateTimeFormat('es-ES', { timeStyle: 'medium', hour12: false })
</script>

<script setup lang="ts">
const props = defineProps<{ video: PublishedVideo, channel?: string }>()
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
  <button type="button" class="group block w-full text-left" :aria-label="'Reproducir ' + video.title" :interestfor="titleTip" @click="emit('play', $event)">
    <span class="relative block overflow-hidden rounded-lg bg-slate-200">
      <img :src="video.thumbnailUrl" alt="" loading="lazy" width="480" height="270" class="aspect-video h-auto w-full object-cover">
      <span class="absolute bottom-1.5 right-1.5 rounded bg-black/90 px-1.5 py-0.5 text-xs font-semibold text-white">{{ formatDuration(video.durationSeconds) }}</span>
    </span>
    <span ref="title" class="mt-2 line-clamp-2 h-[2.75em] break-words font-semibold leading-snug group-hover:underline">{{ video.title }}</span>
  </button>
  <span :id="titleTip" role="tooltip" popover="hint" class="card-tooltip" @beforetoggle="prepareTooltip">{{ video.title }}</span>
  <div class="mt-1 flex items-center justify-between gap-2">
    <p class="text-sm text-slate-600">
      <span v-if="channel">{{ channel }} · </span>
      <button
        type="button" class="min-h-6 underline decoration-dotted underline-offset-2" :interestfor="timeTip"
        :popovertarget="timeTip" popovertargetaction="show" :aria-expanded="timeOpen" :aria-controls="timeTip"
      >
        <time :datetime="video.publishedAt">{{ dates.format(publication) }}</time>
      </button>
      <span
        :id="timeTip" role="tooltip" popover="hint" class="card-tooltip" @beforetoggle="prepareTooltip"
        @toggle="timeOpen = ($event as ToggleEvent).newState === 'open'"
      >{{ times.format(publication) }}</span>
    </p>
    <slot />
  </div>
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
