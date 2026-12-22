<script setup lang="ts">
import { Play } from '@lucide/vue'
import { formatPosition } from '~/lib/watchload'
import type { PublishedVideo } from '~/lib/youtubeTypes'

const props = defineProps<{ video: PublishedVideo, seconds: number, external: boolean, disabled?: boolean }>()
const emit = defineEmits<{ play: [event: MouseEvent] }>()
const label = computed(() => 'Continuar ' + props.video.title + ' desde ' + formatPosition(props.seconds)
  + (props.external ? ' en YouTube' : ''))
const url = computed(() => {
  const target = new URL(props.video.url)
  target.searchParams.set('t', String(props.seconds) + 's')
  return target.href
})
</script>

<template>
  <component
    :is="external ? 'a' : 'button'"
    v-bind="external ? { href: url, target: '_blank', rel: 'noopener noreferrer' } : { type: 'button', disabled }"
    class="group relative ml-auto grid h-11 w-[78px] shrink-0 place-items-center overflow-hidden rounded-md bg-slate-950"
    :aria-label="label" :title="label" @click="!external && emit('play', $event)"
  >
    <img :src="video.thumbnailUrl" alt="" class="absolute inset-0 size-full object-cover">
    <span class="relative grid size-7 place-items-center rounded-full bg-black/75 text-white group-hover:bg-red-700">
      <Play class="size-4 fill-current" aria-hidden="true" />
    </span>
    <PlaybackBar :seconds="seconds" :duration="video.durationSeconds" />
  </component>
</template>
