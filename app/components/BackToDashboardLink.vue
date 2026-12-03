<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'

defineProps<{ showLabelInPortrait?: boolean }>()
</script>

<template>
  <NuxtLink
    to="/" aria-label="Volver al panel"
    class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-md border border-slate-300 px-2 font-semibold hover:bg-slate-100 sm:px-3"
    :class="{ 'portrait:px-3': showLabelInPortrait }"
  >
    <ArrowLeft class="size-4" aria-hidden="true" />
    <span class="back-label hidden sm:inline" :class="{ 'portrait:inline': showLabelInPortrait }">Volver al panel</span>
  </NuxtLink>
</template>

<style scoped>
@media (orientation: landscape) and (pointer: coarse) and (max-height: 767px) {
  .back-label { display: none; }
}
</style>
