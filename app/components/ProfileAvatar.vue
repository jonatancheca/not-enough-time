<script setup lang="ts">
import { Settings } from '@lucide/vue'

const props = defineProps<{ email?: string }>()
const loaded = ref(false)
watch(() => props.email, () => {
  loaded.value = false
})
</script>

<template>
  <span class="relative grid size-9 place-items-center" aria-hidden="true">
    <Settings v-if="!loaded" class="size-5" />
    <img
      v-if="email" v-show="loaded" :key="email" :src="'/api/personal/avatar'" alt=""
      class="absolute inset-0 size-9 rounded-full object-cover" @load="loaded = true" @error="loaded = false"
    >
  </span>
</template>
