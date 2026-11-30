<script setup lang="ts">
import { computed } from 'vue'
import { formatInteger } from '~/lib/watchload'

const props = defineProps<{
  shareOfMonth: number
  watchedPercent?: number | null
}>()

const description = computed(() => {
  const share = formatInteger(props.shareOfMonth * 100)
  const watched = props.watchedPercent == null ? 'Sin estimación' : `${props.watchedPercent} % visto estimado del canal`
  return `${share} % del tiempo publicado entre tus canales. ${watched}`
})
</script>

<template>
  <div
    role="img"
    :aria-label="description"
    class="mt-3 grid h-3 auto-rows-fr overflow-hidden rounded-sm bg-slate-100"
  >
    <div class="bg-red-500" :style="{ width: `${shareOfMonth * 100}%` }" />
    <div v-if="watchedPercent != null" class="bg-green-600" :style="{ width: `${watchedPercent}%` }" />
  </div>
</template>
