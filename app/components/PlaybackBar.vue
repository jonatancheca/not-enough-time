<script setup lang="ts">
defineProps<{ seconds?: number, duration: number }>()
</script>

<template>
  <span v-if="seconds && duration > 0" class="absolute inset-x-0 bottom-0 h-1 bg-black/50" aria-hidden="true">
    <span class="block h-full min-w-px bg-red-600" :style="{ width: Math.min(100, seconds / duration * 100) + '%' }" />
  </span>
</template>
