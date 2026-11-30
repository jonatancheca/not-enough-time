<script setup lang="ts">
import { TvMinimalPlay } from '@lucide/vue'

defineProps<{ error?: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <main class="grid min-h-screen place-items-center bg-slate-50 px-5 text-center text-slate-800">
    <div class="grid max-w-md justify-items-center gap-4">
      <div class="grid size-14 place-items-center rounded-xl bg-red-700 text-white">
        <TvMinimalPlay class="size-8" aria-hidden="true" />
      </div>
      <h1 class="text-2xl font-semibold text-slate-950">Not Enough Time</h1>
      <template v-if="error">
        <p role="alert">{{ error }}</p>
        <button type="button" class="min-h-11 rounded-md border border-slate-300 bg-white px-4 font-semibold" @click="$emit('retry')">
          Reintentar
        </button>
      </template>
      <div v-else class="grid justify-items-center gap-3">
        <p role="status">Cargando tus datos de YouTube…</p>
        <progress aria-label="Carga de datos" class="h-1.5 w-36 accent-red-700 motion-reduce:hidden" />
      </div>
    </div>
  </main>
</template>
